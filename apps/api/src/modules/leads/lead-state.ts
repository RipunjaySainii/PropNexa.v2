import type { LeadStatus } from '@propnexa/shared';

/** Documented lead state transition machine from docs/API.md. */
export const LEAD_TRANSITIONS: Record<LeadStatus, readonly LeadStatus[]> = {
  SUBMITTED: ['ACCEPTED', 'REJECTED', 'EXPIRED', 'DISPUTED'],
  ACCEPTED: ['SITE_VISIT', 'NEGOTIATION', 'BOOKED', 'EXPIRED', 'CANCELLED', 'DISPUTED'],
  SITE_VISIT: ['NEGOTIATION', 'BOOKED', 'EXPIRED', 'CANCELLED', 'DISPUTED'],
  NEGOTIATION: ['BOOKED', 'EXPIRED', 'CANCELLED', 'DISPUTED'],
  BOOKED: ['CANCELLED'],
  REJECTED: [],
  EXPIRED: [],
  CANCELLED: [],
  DISPUTED: ['ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED'],
};

export function canTransitionLead(from: LeadStatus, to: LeadStatus): boolean {
  return LEAD_TRANSITIONS[from].includes(to);
}

export const TERMINAL_LEAD_STATUSES = new Set<LeadStatus>(['REJECTED', 'EXPIRED', 'CANCELLED']);

export function nextMilestoneStatus(current: LeadStatus): 'SITE_VISIT' | 'NEGOTIATION' | null {
  if (current === 'ACCEPTED') return 'SITE_VISIT';
  if (current === 'SITE_VISIT') return 'NEGOTIATION';
  return null;
}
