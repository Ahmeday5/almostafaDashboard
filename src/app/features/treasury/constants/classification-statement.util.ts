import { PdfReport } from '../../../core/pdf/pdf.models';
import { formatPrintCurrency } from '../../../core/utils/print-format.util';
import {
  CapitalClassificationStatement,
  CapitalClassificationStatementEntry,
} from '../models/capital-classification.model';

type StatementTotals = Pick<
  CapitalClassificationStatement,
  'totalDeposits' | 'totalWithdrawals' | 'netBalance'
>;

export interface ClassificationStatementDocument {
  readonly classificationName: string;
  /** Human label of the applied date filter, `null` = every movement. */
  readonly period: string | null;
  readonly totals: StatementTotals;
  /** Every movement of the period (all pages), in any order. */
  readonly entries: readonly CapitalClassificationStatementEntry[];
}

/** Movement type label — the server's Arabic label, else derived from the sign. */
export function classificationEntryTypeLabel(e: CapitalClassificationStatementEntry): string {
  return e.transactionTypeAr || ((e.signedAmount ?? 0) >= 0 ? 'إيداع' : 'سحب');
}

/** `+1٬000 ج.م` / `−500 ج.م` — the sign carries deposit vs. withdrawal. */
function signedCurrency(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  return `${n < 0 ? '−' : '+'}${formatPrintCurrency(Math.abs(n))}`;
}

/**
 * Newest first: by date, then by voucher number (the server numbers vouchers
 * ascending, so a higher number is the later one). Numbers are compared, never
 * rewritten.
 */
function newestFirst(
  a: CapitalClassificationStatementEntry,
  b: CapitalClassificationStatementEntry,
): number {
  const byDate = Date.parse(b.date) - Date.parse(a.date);
  if (byDate) return byDate;
  return String(b.voucherNumber ?? '').localeCompare(String(a.voucherNumber ?? ''), 'en', {
    numeric: true,
  });
}

/** File name for the shared PDF (the share button appends `.pdf`). */
export function classificationStatementFileName(classificationName: string): string {
  return `كشف-تصنيف-${classificationName}`;
}

/** Short text sent alongside the PDF. */
export function classificationStatementCaption(doc: Omit<ClassificationStatementDocument, 'entries'>): string {
  return [
    `*كشف حساب تصنيف — ${doc.classificationName}*`,
    `الفترة: ${doc.period ?? 'كل الحركات'}`,
    `صافي الرصيد: ${formatPrintCurrency(doc.totals.netBalance)}`,
  ].join('\n');
}

/**
 * Classification ledger as a PDF report: classification + period in the
 * header, then التاريخ | رقم السند | النوع | المبلغ | الرصيد التراكمي | الملاحظات.
 */
export function buildClassificationStatementReport(
  doc: ClassificationStatementDocument,
): PdfReport<CapitalClassificationStatementEntry> {
  const rows = [...doc.entries].sort(newestFirst);
  return {
    title: 'كشف حساب تصنيف رأس المال',
    subtitle: doc.classificationName,
    orientation: 'portrait',
    fields: [
      { label: 'التصنيف', value: doc.classificationName },
      { label: 'الفترة', value: doc.period ?? 'كل الحركات' },
      { label: 'عدد الحركات', value: rows.length.toLocaleString('ar-EG') },
    ],
    metrics: [
      { label: 'إجمالي الإيداعات', value: formatPrintCurrency(doc.totals.totalDeposits), tone: 'positive' },
      { label: 'إجمالي السحوبات', value: formatPrintCurrency(doc.totals.totalWithdrawals), tone: 'negative' },
      {
        label: 'صافي الرصيد',
        value: formatPrintCurrency(doc.totals.netBalance),
        tone: doc.totals.netBalance < 0 ? 'negative' : 'accent',
        emphasis: true,
      },
    ],
    table: {
      caption: `الحركات (${rows.length.toLocaleString('ar-EG')})`,
      emptyMessage: doc.period ? 'لا توجد حركات في هذه الفترة' : 'لا توجد حركات على هذا التصنيف',
      rows,
      columns: [
        { key: 'date', header: 'التاريخ', align: 'center', format: 'shortDate', width: '14%' },
        { key: 'voucherNumber', header: 'رقم السند', align: 'center', width: '13%' },
        { key: classificationEntryTypeLabel, header: 'النوع', align: 'center', width: '13%' },
        {
          key: 'signedAmount',
          header: 'المبلغ',
          align: 'end',
          bold: true,
          width: '17%',
          format: (v) => signedCurrency(v as number),
        },
        { key: 'runningBalance', header: 'الرصيد التراكمي', align: 'end', format: 'currency', width: '17%' },
        { key: 'notes', header: 'الملاحظات', align: 'start' },
      ],
    },
  };
}
