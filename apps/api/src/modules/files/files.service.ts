import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { DocumentRegisterInput } from '@propnexa/shared';
import { isAdminRole } from '@propnexa/shared';
import { AppError } from '../../common/errors/app-error';
import { AppConfigService } from '../../config/app-config.service';
import {
  STORAGE_ADAPTER,
  type StorageAdapter,
} from '../../adapters/storage/storage.adapter';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import {
  agencies,
  agencyMemberships,
  bookings,
  builderMembers,
  complianceDocuments,
  leadDisputes,
  projects,
} from '../../db/schema';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { AuditService } from '../audit/audit.service';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import {
  assertUploadKeyBelongsToUser,
  isAllowedDocumentMimeType,
  MAX_UPLOAD_BYTES,
  validateUpload,
} from './file-validation';

export interface UploadedFileLike {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class FilesService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(STORAGE_ADAPTER) private readonly storage: StorageAdapter,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {}

  async uploadFile(user: AuthenticatedUser, file: UploadedFileLike) {
    const detected = validateUpload(file.buffer, file.mimetype, file.size);
    const storageKey = `users/${user.userId}/${crypto.randomUUID()}.${detected.extension}`;
    await this.storage.putObject({
      key: storageKey,
      data: file.buffer,
      contentType: detected.mimeType,
    });
    return {
      storageKey,
      mimeType: detected.mimeType,
      sizeBytes: file.buffer.length,
      originalFilename: file.originalname,
    };
  }

  async presignUpload(
    user: AuthenticatedUser,
    input: { mimeType: string; sizeBytes: number; filename: string },
  ) {
    const mimeType = input.mimeType.trim().toLowerCase();
    if (!isAllowedDocumentMimeType(mimeType)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Unsupported file MIME type. Allowed: PDF, PNG, JPEG, WEBP.',
      );
    }
    if (input.sizeBytes <= 0 || input.sizeBytes > MAX_UPLOAD_BYTES) {
      throw new AppError(
        'VALIDATION_ERROR',
        `File size must be between 1 byte and ${MAX_UPLOAD_BYTES} bytes.`,
      );
    }
    const extMap: Record<string, string> = {
      'application/pdf': 'pdf',
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
    };
    const ext = extMap[mimeType] ?? 'bin';
    const storageKey = `users/${user.userId}/${crypto.randomUUID()}.${ext}`;
    const expiresInSeconds = 300;

    if (this.storage.getPresignedUploadUrl) {
      const presigned = await this.storage.getPresignedUploadUrl({
        key: storageKey,
        contentType: mimeType,
        expiresInSeconds,
      });
      return {
        mode: 's3_presigned' as const,
        uploadUrl: presigned.url,
        storageKey: presigned.key,
        contentType: mimeType,
        expiresInSeconds: presigned.expiresInSeconds,
      };
    }

    return {
      mode: 'direct_upload' as const,
      uploadPath: '/api/v1/files/upload',
      storageKey,
      contentType: mimeType,
      expiresInSeconds,
    };
  }

  async assertOwnedStorageKey(storageKey: string, userId: string): Promise<void> {
    assertUploadKeyBelongsToUser(storageKey, userId);
    const exists = await this.storage.exists(storageKey);
    if (!exists) {
      throw new AppError('VALIDATION_ERROR', 'Uploaded file was not found in storage.');
    }
  }

  async registerDocument(
    user: AuthenticatedUser,
    input: DocumentRegisterInput,
    meta: RequestAuditMeta,
  ) {
    if (input.sizeBytes <= 0 || input.sizeBytes > MAX_UPLOAD_BYTES) {
      throw new AppError('VALIDATION_ERROR', 'Document size must be between 1 byte and 10 MB.');
    }
    if (!isAllowedDocumentMimeType(input.mimeType)) {
      throw new AppError('VALIDATION_ERROR', 'Only PDF, JPG, PNG and WEBP documents are allowed.');
    }
    await this.assertOwnedStorageKey(input.storageKey, user.userId);
    await this.assertOwnerPermission(user, input.ownerType, input.ownerId);

    const [created] = await this.db
      .insert(complianceDocuments)
      .values({
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        docType: input.docType,
        stateCode: input.stateCode ?? null,
        docNumber: input.docNumber ?? null,
        storageKey: input.storageKey,
        originalFilename: input.originalFilename,
        mimeType: input.mimeType,
        sizeBytes: BigInt(input.sizeBytes),
        expiresOn: input.expiresOn ?? null,
        verificationStatus: 'PENDING_REVIEW',
        uploadedByUserId: user.userId,
      })
      .returning();

    await this.audit.log({
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'DOCUMENT_REGISTERED',
      entityType: 'compliance_document',
      entityId: created.id,
      afterJson: {
        ownerType: created.ownerType,
        ownerId: created.ownerId,
        docType: created.docType,
        verificationStatus: created.verificationStatus,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.toDocumentDto(created);
  }

  async getDocumentForDownload(user: AuthenticatedUser, documentId: string) {
    const [doc] = await this.db
      .select()
      .from(complianceDocuments)
      .where(eq(complianceDocuments.id, documentId))
      .limit(1);
    if (!doc) {
      throw new AppError('NOT_FOUND', 'Document not found.');
    }

    const allowed = await this.userCanAccessOwner(user, doc.ownerType, doc.ownerId);
    if (!allowed) {
      throw new AppError('CROSS_TENANT_FORBIDDEN', 'You cannot access this document.');
    }

    let data: Buffer;
    try {
      data = await this.storage.getObject(doc.storageKey);
    } catch {
      throw new AppError('NOT_FOUND', 'Document file not found in storage.');
    }

    return {
      data,
      mimeType: doc.mimeType,
      originalFilename: doc.originalFilename,
      document: this.toDocumentDto(doc),
    };
  }

  private async assertOwnerPermission(
    user: AuthenticatedUser,
    ownerType: DocumentRegisterInput['ownerType'],
    ownerId: string,
  ): Promise<void> {
    const allowed = await this.userCanAccessOwner(user, ownerType, ownerId);
    if (!allowed) {
      throw new AppError('CROSS_TENANT_FORBIDDEN', 'You cannot attach documents to this owner.');
    }
  }

  private async userCanAccessOwner(
    user: AuthenticatedUser,
    ownerType: DocumentRegisterInput['ownerType'],
    ownerId: string,
  ): Promise<boolean> {
    if (isAdminRole(user.role)) return true;

    if (ownerType === 'USER') {
      return ownerId === user.userId;
    }

    if (ownerType === 'AGENCY') {
      const [agency] = await this.db
        .select({ id: agencies.id })
        .from(agencies)
        .where(eq(agencies.id, ownerId))
        .limit(1);
      if (!agency) throw new AppError('NOT_FOUND', 'Agency not found.');
      const [membership] = await this.db
        .select({ id: agencyMemberships.id })
        .from(agencyMemberships)
        .where(
          and(
            eq(agencyMemberships.agencyId, ownerId),
            eq(agencyMemberships.userId, user.userId),
            eq(agencyMemberships.isActive, true),
          ),
        )
        .limit(1);
      const [owned] = await this.db
        .select({ id: agencies.id })
        .from(agencies)
        .where(and(eq(agencies.id, ownerId), eq(agencies.ownerUserId, user.userId)))
        .limit(1);
      return Boolean(membership || owned);
    }

    if (ownerType === 'BUILDER') {
      const member = await this.isBuilderMember(user.userId, ownerId);
      if (member === null) throw new AppError('NOT_FOUND', 'Builder not found.');
      return member;
    }

    if (ownerType === 'PROJECT') {
      const [project] = await this.db
        .select({ builderId: projects.builderId })
        .from(projects)
        .where(eq(projects.id, ownerId))
        .limit(1);
      if (!project) throw new AppError('NOT_FOUND', 'Project not found.');
      return this.isActiveBuilderMember(user.userId, project.builderId);
    }

    if (ownerType === 'BOOKING') {
      const [booking] = await this.db
        .select({ partnerUserId: bookings.partnerUserId, builderId: bookings.builderId })
        .from(bookings)
        .where(eq(bookings.id, ownerId))
        .limit(1);
      if (!booking) throw new AppError('NOT_FOUND', 'Booking not found.');
      if (booking.partnerUserId === user.userId) return true;
      return this.isActiveBuilderMember(user.userId, booking.builderId);
    }

    if (ownerType === 'DISPUTE') {
      const [dispute] = await this.db
        .select({ raisedByUserId: leadDisputes.raisedByUserId })
        .from(leadDisputes)
        .where(eq(leadDisputes.id, ownerId))
        .limit(1);
      if (!dispute) throw new AppError('NOT_FOUND', 'Dispute not found.');
      return dispute.raisedByUserId === user.userId;
    }

    return false;
  }

  private async isBuilderMember(userId: string, builderId: string): Promise<boolean | null> {
    const [builder] = await this.db
      .select({ id: builderMembers.builderId })
      .from(builderMembers)
      .where(eq(builderMembers.builderId, builderId))
      .limit(1);
    // Distinguish a missing builder from a builder with no members is not required here;
    // only active memberships grant access.
    if (!builder) return false;
    return this.isActiveBuilderMember(userId, builderId);
  }

  private async isActiveBuilderMember(userId: string, builderId: string): Promise<boolean> {
    const [membership] = await this.db
      .select({ id: builderMembers.id })
      .from(builderMembers)
      .where(
        and(
          eq(builderMembers.userId, userId),
          eq(builderMembers.builderId, builderId),
          eq(builderMembers.isActive, true),
        ),
      )
      .limit(1);
    return Boolean(membership);
  }

  toDocumentDto(doc: typeof complianceDocuments.$inferSelect) {
    return {
      id: doc.id,
      ownerType: doc.ownerType,
      ownerId: doc.ownerId,
      docType: doc.docType,
      stateCode: doc.stateCode,
      docNumber: doc.docNumber,
      originalFilename: doc.originalFilename,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes.toString(),
      expiresOn: doc.expiresOn,
      verificationStatus: doc.verificationStatus,
      createdAt: doc.createdAt.toISOString(),
    };
  }
}
