import { describe, expect, it } from 'vitest';
import {
  normalizePaymentMode,
  normalizeUtrReference,
  paymentProofDownloadFilename,
  paymentProofFileMetadata,
} from './payment-proof-helpers';

describe('payment proof helpers', () => {
  it('normalizes UTR references and payment modes for idempotent storage', () => {
    expect(normalizeUtrReference('  m5utr0001  ')).toBe('M5UTR0001');
    expect(normalizePaymentMode('  bank transfer  ')).toBe('BANK_TRANSFER');
    expect(normalizePaymentMode('neft')).toBe('NEFT');
  });

  it('derives private download metadata from the server-owned storage extension', () => {
    expect(paymentProofFileMetadata('users/u/1.pdf')).toEqual({
      extension: 'pdf',
      mimeType: 'application/pdf',
    });
    expect(paymentProofFileMetadata('users/u/1.png')).toEqual({
      extension: 'png',
      mimeType: 'image/png',
    });
    expect(paymentProofFileMetadata('users/u/1.webp')).toEqual({
      extension: 'webp',
      mimeType: 'image/webp',
    });
    expect(paymentProofFileMetadata('users/u/1.unknown')).toEqual({
      extension: 'unknown',
      mimeType: 'application/octet-stream',
    });
  });

  it('builds a safe filename from the proof id and extension', () => {
    expect(
      paymentProofDownloadFilename(
        '00000000-0000-4000-8000-000000000001',
        'users/u/1.jpg',
      ),
    ).toBe('payment-proof-00000000-0000-4000-8000-000000000001.jpg');
  });
});
