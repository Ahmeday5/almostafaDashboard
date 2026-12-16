import { environment } from '../../../environments/environment';

/**
 * Cell formatting shared by every printable/exportable document (browser
 * print reports and generated PDFs) so the same value always reads the same
 * way on paper, whatever produced it.
 */

/** Describes one column in a printable table. */
export interface PrintColumn<T> {
  /** Picks a property off the row, or computes the value from the row. */
  readonly key: keyof T | ((row: T) => unknown);
  readonly header: string;
  readonly align?: 'start' | 'center' | 'end';
  /** CSS width hint (e.g. `'120px'`, `'12%'`). Otherwise auto. */
  readonly width?: string;
  /**
   * Either a named formatter (consistent with the app's pipes) or a custom
   * function. Custom functions receive the resolved value and the row.
   */
  readonly format?:
    | 'currency'
    | 'date'
    | 'shortDate'
    | 'percent'
    | 'number'
    | ((value: unknown, row: T) => string);
  /** Visual emphasis — use sparingly (totals, identifiers). */
  readonly bold?: boolean;
  /**
   * Semantic colour of the cell's text (receipts green, payments red,
   * running balance blue…). A function lets the colour depend on the row.
   * Empty cells (`—`) stay neutral regardless.
   */
  readonly tone?: PrintTone | ((row: T) => PrintTone | undefined);
}

/** Semantic colour of a printed cell. */
export type PrintTone = 'positive' | 'negative' | 'info';

/** Hex colour for a {@link PrintTone}, shared by every printable document. */
export const PRINT_TONE_COLOR: Readonly<Record<PrintTone, string>> = {
  positive: '#0f7b3f',
  negative: '#c0392b',
  info: '#1d4ed8',
};

/** Resolves a column's tone for a row (static value or per-row function). */
export function resolvePrintTone<T>(col: PrintColumn<T>, row: T): PrintTone | undefined {
  return typeof col.tone === 'function' ? col.tone(row) : col.tone;
}

/**
 * "رقم السند" printed as a 1-based running number over `rows` — display only;
 * the server's voucher number stays the record's real identifier.
 */
export function serialColumn<T extends object>(
  rows: readonly T[],
  header = 'رقم السند',
): PrintColumn<T> {
  const serial = new Map<T, number>(rows.map((row, i) => [row, i + 1]));
  return { key: (row) => serial.get(row) ?? '', header, align: 'center' };
}

/** One totals cell: plain text, or text carrying a semantic colour. */
export type PrintTotalsCell = string | null | { readonly text: string; readonly tone?: PrintTone };

/** Normalises a totals cell to `{ text, tone }`. */
export function normalizeTotalsCell(cell: PrintTotalsCell): { text: string; tone?: PrintTone } {
  if (cell === null || cell === undefined) return { text: '' };
  return typeof cell === 'string' ? { text: cell } : { text: cell.text, tone: cell.tone };
}

/** Optional totals row appended below the table body. */
export interface PrintTotals {
  /** Label cell text (defaults to "الإجمالي"). */
  readonly label?: string;
  /** Spans applied to the label cell (defaults to 1). */
  readonly labelColSpan?: number;
  /**
   * Cells after the label. Each entry's index maps 1-to-1 against the columns
   * starting at `labelColSpan`. Use `null` for an empty cell; pass
   * `{ text, tone }` to colour a total (green receipts, red payments…).
   */
  readonly cells: ReadonlyArray<PrintTotalsCell>;
}

const EMPTY = '—';

const MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
] as const;

/** Resolved + formatted text for one cell. */
export function formatPrintCell<T>(col: PrintColumn<T>, row: T): string {
  const raw = typeof col.key === 'function'
    ? col.key(row)
    : (row as Record<string, unknown>)[col.key as string];

  if (typeof col.format === 'function') return col.format(raw, row);
  if (raw === null || raw === undefined || raw === '') return EMPTY;

  switch (col.format) {
    case 'currency':  return formatPrintCurrency(raw);
    case 'date':      return formatPrintDate(raw, 'long');
    case 'shortDate': return formatPrintDate(raw, 'short');
    case 'percent':   return formatPrintPercent(raw);
    case 'number':    return formatPrintNumber(raw);
    default:          return String(raw);
  }
}

/** `15000.4` → `١٥٬٠٠٠ ج.م` (rounded, like the on-screen currency pipe). */
export function formatPrintCurrency(raw: unknown): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return EMPTY;
  return `${Math.round(n).toLocaleString('ar-EG')} ${environment.currency}`;
}

export function formatPrintNumber(raw: unknown): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return EMPTY;
  return n.toLocaleString('ar-EG');
}

export function formatPrintPercent(raw: unknown): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return EMPTY;
  return `${n}%`;
}

/** `short` → `5/3/2026` · `long` → `5 مارس 2026`. */
export function formatPrintDate(raw: unknown, kind: 'short' | 'long' = 'short'): string {
  if (raw === null || raw === undefined || raw === '') return EMPTY;
  const date = raw instanceof Date ? raw : new Date(String(raw));
  if (Number.isNaN(date.getTime())) return EMPTY;
  const d = date.getDate();
  const y = date.getFullYear();
  return kind === 'short'
    ? `${d}/${date.getMonth() + 1}/${y}`
    : `${d} ${MONTHS[date.getMonth()]} ${y}`;
}

/** `5/3/2026 — 14:05` */
export function formatPrintDateTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${formatPrintDate(date, 'short')} — ${hh}:${mm}`;
}

/**
 * Minimal HTML escaper for values interpolated into generated markup.
 * Covers the five characters that change parser state.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
