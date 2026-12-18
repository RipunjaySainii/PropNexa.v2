import { eq } from 'drizzle-orm';
import type { AuthUserDto, UserRole } from '@propnexa/shared';
import { isAdminRole, isPartnerRole } from '@propnexa/shared';
import type { Database, DbExecutor } from '../../db/db.module';
import {
  builderMembers,
  partnerProfiles,
  users,
  type UserRow,
} from '../../db/schema';

export async function buildAuthUserDto(
  db: Database | DbExecutor,
  user: UserRow,
  mfaVerified: boolean,
): Promise<AuthUserDto> {
  const dto: AuthUserDto = {
    id: user.id,
    email: user.email ?? null,
    phoneE164: user.phoneE164,
    fullName: user.fullName,
    role: user.role as UserRole,
    status: user.status,
    totpEnabled: user.totpEnabled,
    mfaVerified: isAdminRole(user.role) ? mfaVerified && user.totpEnabled : mfaVerified,
    preferredLanguage: user.preferredLanguage,
  };

  if (isPartnerRole(user.role)) {
    const [profile] = await db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, user.id))
      .limit(1);
    dto.partnerProfile = profile
      ? {
          partnerKind: profile.partnerKind,
          kycStatus: profile.kycStatus,
          primaryCityId: profile.primaryCityId ?? null,
          currentTierCache: profile.currentTierCache,
        }
      : null;
  }

  if (user.role === 'BUILDER_USER') {
    const memberships = await db
      .select()
      .from(builderMembers)
      .where(eq(builderMembers.userId, user.id));
    dto.builderMemberships = memberships.map((membership) => ({
      builderId: membership.builderId,
      memberRole: membership.memberRole,
      isActive: membership.isActive,
    }));
  }

  return dto;
}

export async function getUserById(db: Database | DbExecutor, userId: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return row ?? null;
}
