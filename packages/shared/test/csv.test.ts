import { describe, expect, it } from 'vitest';
import {
  contentDispositionAttachment,
  csvRangeFilename,
  escapeCsvCell,
  sanitizeCsvFilename,
  serializeCsv,
} from '../src/csv';

describe('CSV serializer', () => {
  it('neutralizes spreadsheet formula prefixes with a leading single quote', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+1+2')).toBe("'+1+2");
    expect(escapeCsvCell('-1+2')).toBe("'-1+2");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
    expect(escapeCsvCell('\t=1')).toBe("'\t=1");
    expect(escapeCsvCell('\r=1')).toBe('"\'\r=1"');
  });

  it('keeps ordinary values unchanged and applies RFC 4180 quoting', () => {
    expect(escapeCsvCell('plain')).toBe('plain');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(42n)).toBe('42');
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvCell('a\r\nb')).toBe('"a\r\nb"');
  });

  it('serializes headers and rows with CRLF endings', () => {
    const csv = serializeCsv(
      ['Name', 'Amount'],
      [
        ['=HYPERLINK("http://evil")', '-29925000'],
        ['Asha, Rao', '100'],
      ],
    );
    expect(csv).toBe(
      'Name,Amount\r\n' +
        '"\'=HYPERLINK(""http://evil"")",\'-29925000\r\n' +
        '"Asha, Rao",100\r\n',
    );
  });

  it('builds safe attachment filenames without CRLF or path traversal', () => {
    expect(sanitizeCsvFilename('dealkarta-commission-statement-2026-12-24.csv')).toBe(
      'dealkarta-commission-statement-2026-12-24.csv',
    );
    expect(sanitizeCsvFilename('../../evil\r\nX-Injected: 1.csv')).toBe('evil-X-Injected-1.csv');
    expect(sanitizeCsvFilename('statement')).toBe('statement.csv');
    expect(sanitizeCsvFilename('')).toBe('dealkarta-export.csv');
    expect(contentDispositionAttachment('q1 summary.csv')).toBe(
      'attachment; filename="q1-summary.csv"',
    );
    expect(csvRangeFilename('dealkarta-ledger-gst', '2026-10-01', '2026-12-31')).toBe(
      'dealkarta-ledger-gst-2026-10-01-to-2026-12-31.csv',
    );
  });
});
