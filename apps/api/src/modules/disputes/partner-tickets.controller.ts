import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import {
  PARTNER_ROLES,
  ticketCreateSchema,
  ticketListQuerySchema,
  type TicketCreateInput,
  type TicketListQueryInput,
} from '@propnexa/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { getRequestAuditMeta } from '../../common/http-request-meta';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedRequest } from '../../common/types/authenticated-request';
import { TicketsService } from './tickets.service';

@Controller('partner/tickets')
@Roles(...PARTNER_ROLES)
export class PartnerTicketsController {
  constructor(private readonly ticketsService: TicketsService) {}

  @Post()
  createTicket(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(ticketCreateSchema)) body: TicketCreateInput,
  ) {
    return this.ticketsService.createTicket(
      req.user!,
      body,
      getRequestAuditMeta(req),
    );
  }

  @Get()
  listTickets(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(ticketListQuerySchema)) query: TicketListQueryInput,
  ) {
    return this.ticketsService.listTickets(req.user!.userId, query);
  }
}
