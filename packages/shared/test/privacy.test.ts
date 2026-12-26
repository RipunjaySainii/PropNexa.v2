import { describe, expect, it } from 'vitest';
import {
  canTransitionDataRightsRequestStatus,
  dataRightsAllowedNextStatuses,
  isDataRightsRequestTerminal,
  resolveConsentWithdrawal,
} from '../src/privacy';
import {
  DATA_RIGHTS_REQUEST_STATUSES,
  DATA_RIGHTS_REQUEST_TYPES,
} from '../src/enums';
import {
  createDataRightsRequestSchema,
  updateDataRightsRequestSchema,
} from '../src/schemas/milestone5';

describe('consent withdrawal and data-rights transitions', () => {
  it('sets withdrawn_at once and returns the original timestamp on repeats without updating', () => {
    const now = new Date('2026-12-24T10:00:00.000Z');
    const first = resolveConsentWithdrawal(null, now);
    expect(first).toEqual({
      alreadyWithdrawn: false,
      withdrawnAt: now,
      shouldUpdate: true,
    });

    const original = new Date('2026-12-01T08:30:00.000Z');
    const second = resolveConsentWithdrawal(original, now);
    expect(second).toEqual({
      alreadyWithdrawn: true,
      withdrawnAt: original,
      shouldUpdate: false,
    });
    expect(second.withdrawnAt).not.toBe(now);
  });

  it('allows only the PENDING -> IN_REVIEW -> COMPLETED/REJECTED workflow', () => {
    expect(canTransitionDataRightsRequestStatus('PENDING', 'IN_REVIEW')).toBe(true);
    expect(canTransitionDataRightsRequestStatus('PENDING', 'REJECTED')).toBe(true);
    expect(canTransitionDataRightsRequestStatus('PENDING', 'COMPLETED')).toBe(false);
    expect(canTransitionDataRightsRequestStatus('IN_REVIEW', 'COMPLETED')).toBe(true);
    expect(canTransitionDataRightsRequestStatus('IN_REVIEW', 'REJECTED')).toBe(true);
    expect(canTransitionDataRightsRequestStatus('IN_REVIEW', 'PENDING')).toBe(false);
    expect(canTransitionDataRightsRequestStatus('COMPLETED', 'IN_REVIEW')).toBe(false);
    expect(canTransitionDataRightsRequestStatus('REJECTED', 'COMPLETED')).toBe(false);
    expect(dataRightsAllowedNextStatuses('PENDING')).toEqual(['IN_REVIEW', 'REJECTED']);
    expect(isDataRightsRequestTerminal('COMPLETED')).toBe(true);
    expect(isDataRightsRequestTerminal('REJECTED')).toBe(true);
    expect(isDataRightsRequestTerminal('IN_REVIEW')).toBe(false);
    expect(DATA_RIGHTS_REQUEST_STATUSES).toContain('PENDING');
    expect(DATA_RIGHTS_REQUEST_TYPES).toContain('ERASURE');
  });

  it('requires notes and resolution notes when rejecting a request', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(
      createDataRightsRequestSchema.parse({
        requestType: 'ERASURE',
        leadId: id,
        notes: 'Please erase my marketing preferences.',
      }),
    ).toMatchObject({ requestType: 'ERASURE', leadId: id });
    expect(() =>
      createDataRightsRequestSchema.parse({
        requestType: 'ERASURE',
        notes: 'no',
      }),
    ).toThrow();
    expect(() =>
      updateDataRightsRequestSchema.parse({ status: 'REJECTED' }),
    ).toThrow(/resolution notes/i);
    expect(
      updateDataRightsRequestSchema.parse({
        status: 'COMPLETED',
        resolutionNotes: 'Operational erasure completed; statutory ledger retained.',
      }),
    ).toMatchObject({ status: 'COMPLETED' });
  });
});
