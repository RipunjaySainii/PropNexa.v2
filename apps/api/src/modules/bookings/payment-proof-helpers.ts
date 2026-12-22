export function normalizeUtrReference(value: string): string {
  return value.trim().toUpperCase();
}

export function normalizePaymentMode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '_');
}

export interface PaymentProofFileMetadata {
  mimeType: string;
  extension: string;
}

const EXTENSION_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function paymentProofFileMetadata(storageKey: string): PaymentProofFileMetadata {
  const match = /\.([a-z0-9]+)$/i.exec(storageKey);
  const extension = match ? match[1].toLowerCase() : 'bin';
  return {
    extension,
    mimeType: EXTENSION_MIME[extension] ?? 'application/octet-stream',
  };
}

export function paymentProofDownloadFilename(proofId: string, storageKey: string): string {
  const { extension } = paymentProofFileMetadata(storageKey);
  return `payment-proof-${proofId}.${extension}`;
}
