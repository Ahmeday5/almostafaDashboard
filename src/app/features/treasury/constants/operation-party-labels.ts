import { BadgeType } from '../../../shared/components/badge/badge.component';
import { ApiError } from '../../../core/models/api-response.model';
import { OperationPartyType } from '../models/treasury.model';

export const OPERATION_PARTY_LABELS: Readonly<Record<OperationPartyType, string>> = {
  Customer: 'عميل',
  Supplier: 'مورد',
  Shareholder: 'مساهم',
  SubAccount: 'حساب فرعي',
  Representative: 'مندوب',
  Treasury: 'خزنة',
  Company: 'الشركة',
};

export const OPERATION_PARTY_BADGE: Readonly<Record<OperationPartyType, BadgeType>> = {
  Customer: 'info',
  Supplier: 'warn',
  Shareholder: 'purple',
  SubAccount: 'teal',
  Representative: 'pink',
  Treasury: 'ok',
  Company: 'bad',
};

/**
 * Operations whose "الجهة" is the source document itself rather than the
 * company account (`referenceType` → label). Takes precedence over `partyType`.
 */
const OPERATION_REFERENCE_PARTY: Readonly<Record<string, { text: string; type: BadgeType }>> = {
  Revenue: { text: 'إيرادات', type: 'ok' },
  Expense: { text: 'مصروفات', type: 'bad' },
};

export function operationReferenceParty(op: {
  referenceType: string;
}): { text: string; type: BadgeType } | null {
  return OPERATION_REFERENCE_PARTY[op.referenceType] ?? null;
}

/** Shown on edit/delete buttons of operations owned by another screen. */
export const OPERATION_LOCKED_HINT = 'هذه العملية تُعدَّل من شاشتها الأصلية';

/**
 * Arabic message for a failed operation edit/delete. 400 keeps the server's
 * (already translated) reason — e.g. insufficient balance.
 */
export function operationMutationError(err: ApiError): string {
  switch (err.status) {
    case 403:
      return 'ليس لديك صلاحية لتعديل هذه العملية';
    case 404:
      return 'العملية غير موجودة';
    default:
      return err.message;
  }
}

/** A customer installment payment: deleting it re-allocates the remaining payments. */
export function isInstallmentOperation(op: { referenceType: string }): boolean {
  return op.referenceType === 'Installment';
}
