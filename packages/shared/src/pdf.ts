import { BRAND } from './brand.js';

export interface PdfColumn {
  header: string;
  widthChars: number;
  align?: 'left' | 'right';
}

export interface SimplePdfReportInput {
  title: string;
  subtitle?: string;
  metadataLines?: readonly string[];
  columns: readonly PdfColumn[];
  rows: ReadonlyArray<ReadonlyArray<string>>;
  footerLines?: readonly string[];
}

const PAGE_WIDTH = 842; // A4 landscape width in points
const PAGE_HEIGHT = 595; // A4 landscape height in points
const MARGIN_X = 36;
const HEADER_TOP = PAGE_HEIGHT - 36;
const LINE_HEIGHT = 13;
const ROW_HEIGHT = 16;
const CHAR_WIDTH_PT = 4.6; // Approximate Helvetica 8pt average char width

function sanitizePdfText(input: string): string {
  return input
    .replaceAll('₹', 'INR ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '?')
    .trim();
}

function escapePdfLiteral(input: string): string {
  return sanitizePdfText(input)
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)');
}

function fitCell(text: string, maxChars: number): string {
  const clean = sanitizePdfText(text);
  if (clean.length <= maxChars) return clean;
  return maxChars > 3
    ? `${clean.slice(0, maxChars - 3)}...`
    : clean.slice(0, maxChars);
}

function computeColumnPositions(columns: readonly PdfColumn[]): number[] {
  const availableWidth = PAGE_WIDTH - MARGIN_X * 2;
  const totalChars = Math.max(
    1,
    columns.reduce((sum, col) => sum + col.widthChars + 2, 0),
  );
  const positions: number[] = [];
  let cursor = MARGIN_X;
  for (const col of columns) {
    positions.push(cursor);
    cursor += ((col.widthChars + 2) / totalChars) * availableWidth;
  }
  return positions;
}

function renderPageStream(
  input: SimplePdfReportInput,
  pageRows: ReadonlyArray<ReadonlyArray<string>>,
  pageNumber: number,
  totalPages: number,
  includeFooter: boolean,
): string {
  const ops: string[] = [];
  const colPositions = computeColumnPositions(input.columns);

  // Navy header banner (#10243A -> 0.063 0.141 0.227)
  ops.push('0.063 0.141 0.227 rg');
  ops.push(`${MARGIN_X} ${HEADER_TOP - 38} ${PAGE_WIDTH - MARGIN_X * 2} 38 re f`);
  // Emerald accent bar (#16A078 -> 0.086 0.627 0.471)
  ops.push('0.086 0.627 0.471 rg');
  ops.push(`${MARGIN_X} ${HEADER_TOP - 41} ${PAGE_WIDTH - MARGIN_X * 2} 3 re f`);

  // Title in white
  ops.push('BT');
  ops.push('/F2 13 Tf');
  ops.push('1 1 1 rg');
  ops.push(`${MARGIN_X + 12} ${HEADER_TOP - 18} Td`);
  ops.push(`(${escapePdfLiteral(input.title)}) Tj`);
  ops.push('ET');

  if (input.subtitle) {
    ops.push('BT');
    ops.push('/F1 8.5 Tf');
    ops.push('0.85 0.90 0.95 rg');
    ops.push(`${MARGIN_X + 12} ${HEADER_TOP - 31} Td`);
    ops.push(`(${escapePdfLiteral(input.subtitle)}) Tj`);
    ops.push('ET');
  }

  let y = HEADER_TOP - 58;
  const meta = input.metadataLines ?? [];
  if (meta.length > 0) {
    ops.push('0.28 0.33 0.41 rg');
    for (const line of meta) {
      ops.push('BT');
      ops.push('/F1 8.5 Tf');
      ops.push(`${MARGIN_X} ${y} Td`);
      ops.push(`(${escapePdfLiteral(line)}) Tj`);
      ops.push('ET');
      y -= LINE_HEIGHT;
    }
    y -= 4;
  }

  // Table header background
  ops.push('0.93 0.95 0.97 rg');
  ops.push(`${MARGIN_X} ${y - 4} ${PAGE_WIDTH - MARGIN_X * 2} 18 re f`);

  // Table header labels
  ops.push('0.063 0.141 0.227 rg');
  for (let i = 0; i < input.columns.length; i++) {
    const col = input.columns[i]!;
    const x = colPositions[i]!;
    ops.push('BT');
    ops.push('/F2 8 Tf');
    ops.push(`${x.toFixed(1)} ${(y + 2).toFixed(1)} Td`);
    ops.push(`(${escapePdfLiteral(fitCell(col.header, col.widthChars))}) Tj`);
    ops.push('ET');
  }
  y -= ROW_HEIGHT + 4;

  // Table rows
  for (let r = 0; r < pageRows.length; r++) {
    const row = pageRows[r]!;
    if (r % 2 === 1) {
      ops.push('0.975 0.98 0.99 rg');
      ops.push(`${MARGIN_X} ${y - 4} ${PAGE_WIDTH - MARGIN_X * 2} ${ROW_HEIGHT} re f`);
    }
    ops.push('0.12 0.16 0.22 rg');
    for (let c = 0; c < input.columns.length; c++) {
      const col = input.columns[c]!;
      const raw = row[c] ?? '';
      const x = colPositions[c]!;
      const fitted = fitCell(raw, col.widthChars);
      const xOffset =
        col.align === 'right'
          ? Math.max(0, (col.widthChars - fitted.length) * CHAR_WIDTH_PT)
          : 0;
      ops.push('BT');
      ops.push('/F1 7.8 Tf');
      ops.push(`${(x + xOffset).toFixed(1)} ${y.toFixed(1)} Td`);
      ops.push(`(${escapePdfLiteral(fitted)}) Tj`);
      ops.push('ET');
    }
    y -= ROW_HEIGHT;
  }

  if (includeFooter && input.footerLines && input.footerLines.length > 0) {
    y -= 6;
    ops.push('0.80 0.84 0.88 RG');
    ops.push(`${MARGIN_X} ${y + 8} m ${PAGE_WIDTH - MARGIN_X} ${y + 8} l S`);
    ops.push('0.15 0.20 0.28 rg');
    for (const line of input.footerLines) {
      ops.push('BT');
      ops.push('/F2 8.5 Tf');
      ops.push(`${MARGIN_X} ${y - 4} Td`);
      ops.push(`(${escapePdfLiteral(line)}) Tj`);
      ops.push('ET');
      y -= LINE_HEIGHT;
    }
  }

  // Page footer
  ops.push('BT');
  ops.push('/F1 7.5 Tf');
  ops.push('0.45 0.50 0.58 rg');
  ops.push(`${MARGIN_X} 20 Td`);
  ops.push(
    `(${escapePdfLiteral(`${BRAND.name} Commission Statement - Page ${pageNumber} of ${totalPages}`)}) Tj`,
  );
  ops.push('ET');

  return ops.join('\n');
}

/**
 * Generates a lightweight, zero-dependency PDF 1.4 tabular report in A4 landscape.
 * Uses standard Type1 Helvetica fonts with ASCII-safe text rendering.
 */
export function buildSimplePdfReport(input: SimplePdfReportInput): Uint8Array {
  const metaCount = input.metadataLines?.length ?? 0;
  const footerCount = input.footerLines?.length ?? 0;
  const topSpace = 92 + metaCount * LINE_HEIGHT;
  const bottomSpace = 44 + (footerCount > 0 ? footerCount * LINE_HEIGHT + 14 : 0);
  const maxRowsPerPage = Math.max(8, Math.floor((PAGE_HEIGHT - topSpace - bottomSpace) / ROW_HEIGHT));

  const chunks: Array<ReadonlyArray<ReadonlyArray<string>>> = [];
  if (input.rows.length === 0) {
    chunks.push([]);
  } else {
    for (let i = 0; i < input.rows.length; i += maxRowsPerPage) {
      chunks.push(input.rows.slice(i, i + maxRowsPerPage));
    }
  }

  // Objects:
  // 1: Catalog
  // 2: Pages
  // 3: Font Helvetica (/F1)
  // 4: Font Helvetica-Bold (/F2)
  // 5..: [PageObj, ContentObj] per page
  const objects: string[] = [];
  const pageObjectIds: number[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const pageObjId = 5 + i * 2;
    pageObjectIds.push(pageObjId);
  }

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${chunks.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';

  for (let i = 0; i < chunks.length; i++) {
    const pageObjId = 5 + i * 2;
    const contentObjId = pageObjId + 1;
    const stream = renderPageStream(
      input,
      chunks[i]!,
      i + 1,
      chunks.length,
      i === chunks.length - 1,
    );
    const streamLength = Buffer.byteLength(stream, 'latin1');
    objects[pageObjId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`;
    objects[contentObjId] = `<< /Length ${streamLength} >>\nstream\n${stream}\nendstream`;
  }

  let output = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(output, 'latin1');
    output += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(output, 'latin1');
  output += `xref\n0 ${objects.length}\n`;
  output += '0000000000 65535 f \n';
  for (let id = 1; id < objects.length; id++) {
    output += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(output, 'latin1'));
}
