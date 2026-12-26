import {
  DATA_RIGHTS_REQUEST_TRANSITIONS,
  type DataRightsRequestStatus,
} from './enums.js';

export interface DataRightsRequestDto {
  id: string;
  requesterUserId: string;
  requesterFullName: string | null;
  requesterEmail: string | null;
  leadId: string | null;
  leadCode: string | null;
  requestType: string;
  status: string;
  notes: string;
  resolutionNotes: string | null;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConsentWithdrawalResponseDto {
  leadId: string;
  consentId: string;
  withdrawnAt: string;
  alreadyWithdrawn: boolean;
}

export interface ConsentWithdrawalTransition {
  alreadyWithdrawn: boolean;
  withdrawnAt: Date;
  shouldUpdate: boolean;
}

/**
 * One-way consent withdrawal: a second withdrawal returns the original
 * timestamp without issuing another UPDATE (the DB trigger rejects repeats).
 */
export function resolveConsentWithdrawal(
  existingWithdrawnAt: Date | null | undefined,
  now: Date = new Date(),
): ConsentWithdrawalTransition {
  if (existingWithdrawnAt) {
    return { alreadyWithdrawn: true, withdrawnAt: existingWithdrawnAt, shouldUpdate: false };
  }
  return { alreadyWithdrawn: false, withdrawnAt: now, shouldUpdate: true };
}

export function canTransitionDataRightsRequestStatus(
  from: DataRightsRequestStatus,
  to: DataRightsRequestStatus,
): boolean {
  return DATA_RIGHTS_REQUEST_TRANSITIONS[from].includes(to);
}

export function isDataRightsRequestTerminal(status: DataRightsRequestStatus): boolean {
  return status === 'COMPLETED' || status === 'REJECTED';
}

export function dataRightsAllowedNextStatuses(
  from: DataRightsRequestStatus,
): readonly DataRightsRequestStatus[] {
  return DATA_RIGHTS_REQUEST_TRANSITIONS[from];
}
