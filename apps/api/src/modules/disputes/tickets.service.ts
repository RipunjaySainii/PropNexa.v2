import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type {
  TicketCreateInput,
  TicketListQueryInput,
} from '@propnexa/shared';
import type { RequestAuditMeta } from '../../common/http-request-meta';
import type { AuthenticatedUser } from '../../common/types/authenticated-request';
import { DRIZZLE_DB, type Database } from '../../db/db.module';
import { supportTickets } from '../../db/schema';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class TicketsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async createTicket(
    user: AuthenticatedUser,
    input: TicketCreateInput,
    meta: RequestAuditMeta,
  ) {
    const [ticket] = await this.db
      .insert(supportTickets)
      .values({
        userId: user.userId,
        subject: input.subject,
        category: input.category,
        description: input.description,
        status: 'OPEN',
      })
      .returning();

    await this.audit.log({
      actorUserId: user.userId,
      actorRole: user.role,
      action: 'SUPPORT_TICKET_CREATED',
      entityType: 'support_ticket',
      entityId: ticket.id,
      beforeJson: null,
      afterJson: {
        ticketId: ticket.id,
        ticketCode: ticket.ticketCode,
        category: ticket.category,
        status: ticket.status,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
    });

    return this.toTicketDto(ticket);
  }

  async listTickets(userId: string, query: TicketListQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const conditions: SQL[] = [eq(supportTickets.userId, userId)];
    if (query.status) conditions.push(eq(supportTickets.status, query.status));
    const whereClause = and(...conditions);

    const rows = await this.db
      .select()
      .from(supportTickets)
      .where(whereClause)
      .orderBy(desc(supportTickets.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(supportTickets)
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);

    return {
      data: rows.map((ticket) => this.toTicketDto(ticket)),
      meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
    };
  }

  private toTicketDto(ticket: typeof supportTickets.$inferSelect) {
    return {
      id: ticket.id,
      ticketCode: ticket.ticketCode,
      subject: ticket.subject,
      category: ticket.category,
      description: ticket.description,
      status: ticket.status,
      assignedAdminId: ticket.assignedAdminId,
      createdAt: ticket.createdAt.toISOString(),
      updatedAt: ticket.updatedAt.toISOString(),
    };
  }
}
