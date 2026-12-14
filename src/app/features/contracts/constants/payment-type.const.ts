import { BadgeType } from '../../../shared/components/badge/badge.component';

/** Backend `PaymentType` (`paymentType` on every contract request / response). */
export enum PaymentType {
  /** آجل — installment schedule. */
  Installment = 1,
  /** كاش — paid in full on signing, recorded as completed immediately. */
  Cash = 2,
}

export const PAYMENT_TYPE_LABELS: Readonly<Record<PaymentType, string>> = {
  [PaymentType.Installment]: 'آجل',
  [PaymentType.Cash]: 'كاش',
};

export const PAYMENT_TYPE_BADGE: Readonly<Record<PaymentType, BadgeType>> = {
  [PaymentType.Installment]: 'info',
  [PaymentType.Cash]: 'ok',
};

export const PAYMENT_TYPE_OPTIONS: ReadonlyArray<{ value: PaymentType; label: string }> = [
  { value: PaymentType.Cash, label: PAYMENT_TYPE_LABELS[PaymentType.Cash] },
  { value: PaymentType.Installment, label: PAYMENT_TYPE_LABELS[PaymentType.Installment] },
];

/**
 * Normalises `paymentType` from the wire — the API may serialise the enum by
 * number (`2`) or by name (`"Cash"`). Anything unknown is treated as آجل,
 * the historical default of every pre-existing contract.
 */
export function toPaymentType(value: unknown): PaymentType {
  if (value === PaymentType.Cash || value === String(PaymentType.Cash)) return PaymentType.Cash;
  if (typeof value === 'string' && value.toLowerCase() === 'cash') return PaymentType.Cash;
  return PaymentType.Installment;
}

export const isCashContract = (value: unknown): boolean => toPaymentType(value) === PaymentType.Cash;

export const paymentTypeLabel = (value: unknown): string => PAYMENT_TYPE_LABELS[toPaymentType(value)];

export const paymentTypeBadge = (value: unknown): BadgeType => PAYMENT_TYPE_BADGE[toPaymentType(value)];
