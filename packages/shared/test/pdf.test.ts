import { describe, expect, it } from 'vitest';
import { buildSimplePdfReport } from '../src/pdf.js';

describe('buildSimplePdfReport', () => {
  it('generates a valid single-page PDF 1.4 buffer with header, xref, and EOF', () => {
    const bytes = buildSimplePdfReport({
      title: 'DealKarta Commission Statement',
      subtitle: 'Partner Ledger Export',
      metadataLines: ['Partner: Aarav Sharma', 'Generated: 2026-12-26'],
      columns: [
        { header: 'Booking', widthChars: 14 },
        { header: 'Type', widthChars: 18 },
        { header: 'Amount', widthChars: 18, align: 'right' },
      ],
      rows: [
        ['BK-2026-0001', 'APPROVED', '₹3,15,000.00'],
        ['BK-2026-0002', 'TDS_DEDUCTION', '-₹15,750.00'],
      ],
      footerLines: ['Net Payable: ₹2,99,250.00'],
    });

    const text = Buffer.from(bytes).toString('latin1');
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(text).toContain('/Type /Catalog');
    expect(text).toContain('/Count 1');
    expect(text).toContain('INR 3,15,000.00');
    expect(text).toContain('Page 1 of 1');
  });

  it('paginates across multiple pages when rows exceed one page', () => {
    const rows = Array.from({ length: 65 }, (_, idx) => [
      `BK-${String(idx + 1).padStart(4, '0')}`,
      'ESTIMATED',
      'INR 10,000.00',
    ]);
    const bytes = buildSimplePdfReport({
      title: 'Multi-page Statement',
      columns: [
        { header: 'Booking', widthChars: 12 },
        { header: 'Type', widthChars: 14 },
        { header: 'Amount', widthChars: 14, align: 'right' },
      ],
      rows,
    });

    const text = Buffer.from(bytes).toString('latin1');
    expect(text).toContain('/Count 3');
    expect(text).toContain('Page 1 of 3');
    expect(text).toContain('Page 3 of 3');
  });
});
