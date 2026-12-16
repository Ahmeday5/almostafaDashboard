/**
 * Ready-made Arabic WhatsApp message bodies, sent as plain text through a
 * `wa.me` click-to-chat link (see `whatsappShareUrl`). These are templates —
 * no PDF is attached; the operator can edit the text before sending.
 */

export interface ContractWhatsappInfo {
  clientName: string;
  /** Localised sale date, already formatted for display. */
  dateOfSale?: string | null;
  cashPrice?: number | null;
  /** المدفوع — for a cash contract paid in two parts. */
  downPayment?: number | null;
  /** الباقي / remaining amount outstanding. */
  remainingAmount?: number | null;
  /** إجمالي العقد. */
  totalAmount?: number | null;
  installmentsCount?: number | null;
  installmentAmount?: number | null;
}

export interface InstallmentReminderInfo {
  clientName: string;
  amount: number;
  /** Localised due date. */
  dueDate: string;
  /** Remaining balance after this installment, optional. */
  remainingAmount?: number | null;
}

export interface ReceiptWhatsappInfo {
  clientName: string;
  amount: number;
  /** Localised payment date. */
  date: string;
  /** Remaining balance after this payment, optional. */
  remainingAmount?: number | null;
  voucherNumber?: string | null;
}

/** Egyptian-pound amount, grouped, no decimals unless needed. */
function money(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  return `${n.toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;
}

function line(label: string, value: string): string {
  return `${label}: ${value}`;
}

/** تفاصيل العقد. */
export function contractDetailsMessage(info: ContractWhatsappInfo): string {
  const rows: string[] = [`مرحباً ${info.clientName} 👋`, '', 'تفاصيل عقدك:'];
  if (info.dateOfSale) rows.push(line('تاريخ البيع', info.dateOfSale));
  if (info.cashPrice != null) rows.push(line('سعر البيع', money(info.cashPrice)));
  if (info.downPayment != null) rows.push(line('المدفوع', money(info.downPayment)));
  if (info.totalAmount != null) rows.push(line('إجمالي العقد', money(info.totalAmount)));
  if (info.installmentsCount)
    rows.push(line('عدد الأقساط', `${info.installmentsCount}`));
  if (info.installmentAmount)
    rows.push(line('قيمة القسط', money(info.installmentAmount)));
  if (info.remainingAmount != null) rows.push(line('المتبقّي', money(info.remainingAmount)));
  rows.push('', 'شكراً لتعاملك معنا.');
  return rows.join('\n');
}

/** تذكير قسط. */
export function installmentReminderMessage(info: InstallmentReminderInfo): string {
  const rows = [
    `مرحباً ${info.clientName} 👋`,
    '',
    'تذكير بقسطك المستحق:',
    line('قيمة القسط', money(info.amount)),
    line('تاريخ الاستحقاق', info.dueDate),
  ];
  if (info.remainingAmount != null) rows.push(line('المتبقّي بعد السداد', money(info.remainingAmount)));
  rows.push('', 'برجاء السداد في موعده. شكراً لك.');
  return rows.join('\n');
}

/** إيصال سداد. */
export function receiptMessage(info: ReceiptWhatsappInfo): string {
  const rows = [
    `مرحباً ${info.clientName} 👋`,
    '',
    'تم استلام دفعتك ✅',
    line('المبلغ', money(info.amount)),
    line('التاريخ', info.date),
  ];
  if (info.voucherNumber) rows.push(line('رقم الإيصال', info.voucherNumber));
  if (info.remainingAmount != null) rows.push(line('المتبقّي', money(info.remainingAmount)));
  rows.push('', 'شكراً لك.');
  return rows.join('\n');
}
