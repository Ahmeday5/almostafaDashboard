import { BadgeType } from '../../../shared/components/badge/badge.component';
import {
  RelatedPartyTypeCode,
  VoucherSortBy,
  VoucherType,
  VoucherTypeCode,
} from '../enums/voucher.enums';

/*
 * Display copy for the vouchers feature. Labels of server-provided values
 * (type / party type / reference) are NOT mapped here — the API returns them
 * in Arabic (`typeAr`, `partyTypeAr`, `referenceTypeAr`). Only the option
 * tables of the filters and forms, plus badge tones, live on the client.
 */

/* ── Voucher type (also used by the treasury sub-account screens) ── */

export const VOUCHER_TYPE_LABELS: Readonly<Record<VoucherType, string>> = {
  [VoucherType.Receipt]: 'سند قبض',
  [VoucherType.Payment]: 'سند صرف',
};

export const VOUCHER_TYPE_BADGE: Readonly<Record<VoucherType, BadgeType>> = {
  [VoucherType.Receipt]: 'ok',
  [VoucherType.Payment]: 'bad',
};

export const VOUCHER_TYPE_OPTIONS: ReadonlyArray<{ value: VoucherType; label: string }> = [
  { value: VoucherType.Receipt, label: VOUCHER_TYPE_LABELS[VoucherType.Receipt] },
  { value: VoucherType.Payment, label: VOUCHER_TYPE_LABELS[VoucherType.Payment] },
];

export const VOUCHER_TYPE_CODE_OPTIONS: ReadonlyArray<{ value: VoucherTypeCode; label: string }> = [
  { value: VoucherTypeCode.Receipt, label: VOUCHER_TYPE_LABELS[VoucherType.Receipt] },
  { value: VoucherTypeCode.Payment, label: VOUCHER_TYPE_LABELS[VoucherType.Payment] },
];

/* ── Related-party type (create / edit forms) ── */

export interface PartyTypeOption {
  value: RelatedPartyTypeCode;
  label: string;
}

export const RELATED_PARTY_TYPE_CODE_OPTIONS: ReadonlyArray<PartyTypeOption> = [
  { value: RelatedPartyTypeCode.Customer, label: 'عميل' },
  { value: RelatedPartyTypeCode.Supplier, label: 'مورد' },
  { value: RelatedPartyTypeCode.Other, label: 'أخرى / حساب الشركة' },
  { value: RelatedPartyTypeCode.Representative, label: 'مندوب' },
  { value: RelatedPartyTypeCode.Shareholder, label: 'مساهم' },
  { value: RelatedPartyTypeCode.SubAccount, label: 'حساب فرعي' },
];

/** Party types a Representative may not post against. */
export const REP_HIDDEN_PARTY_TYPES: ReadonlySet<RelatedPartyTypeCode> = new Set([
  RelatedPartyTypeCode.Shareholder,
]);

/**
 * Wire name (`partyType` / `relatedPartyType` on reads) → numeric code for
 * writes. Unknown names (expense, revenue, commission… — never editable as a
 * counterparty) resolve to `null`.
 */
const PARTY_TYPE_CODE_BY_NAME: Readonly<Record<string, RelatedPartyTypeCode>> = {
  customer: RelatedPartyTypeCode.Customer,
  client: RelatedPartyTypeCode.Customer,
  supplier: RelatedPartyTypeCode.Supplier,
  other: RelatedPartyTypeCode.Other,
  company: RelatedPartyTypeCode.Other,
  representative: RelatedPartyTypeCode.Representative,
  shareholder: RelatedPartyTypeCode.Shareholder,
  subaccount: RelatedPartyTypeCode.SubAccount,
};

export function toPartyTypeCode(
  value: string | number | null | undefined,
): RelatedPartyTypeCode | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  if (Number.isInteger(numeric) && RelatedPartyTypeCode[numeric] !== undefined) {
    return numeric as RelatedPartyTypeCode;
  }
  return PARTY_TYPE_CODE_BY_NAME[String(value).toLowerCase()] ?? null;
}

/** Badge tone per party-type wire name (logic only — the text is `partyTypeAr`). */
const PARTY_TYPE_BADGE: Readonly<Record<string, BadgeType>> = {
  customer: 'info',
  supplier: 'purple',
  shareholder: 'teal',
  shareholders: 'teal',
  representative: 'pink',
  subaccount: 'info',
  company: 'warn',
  other: 'warn',
  expense: 'bad',
  revenue: 'ok',
  commissionpayout: 'warn',
};

export function partyTypeBadge(partyType: string | null | undefined): BadgeType {
  return PARTY_TYPE_BADGE[(partyType ?? '').toLowerCase()] ?? 'info';
}

/** Badge tone per reference-type wire name (the text is `referenceTypeAr`). */
const REFERENCE_TYPE_BADGE: Readonly<Record<string, BadgeType>> = {
  installment: 'info',
  supplierpayment: 'warn',
  supplierpurchase: 'warn',
  expense: 'bad',
  revenue: 'ok',
  contractdownpayment: 'teal',
  contract: 'purple',
  transferin: 'ok',
  transferout: 'warn',
  other: 'info',
  clientorder: 'pink',
  shareholdercapital: 'teal',
  shareholderprofitcapitalization: 'teal',
  profitaccrual: 'ok',
  profitdistribution: 'purple',
  subaccounttransfer: 'info',
  representativecommission: 'warn',
  companyprofitshare: 'teal',
  companycapitaladjustment: 'teal',
};

export function referenceTypeBadge(referenceType: string | null | undefined): BadgeType {
  return REFERENCE_TYPE_BADGE[(referenceType ?? '').toLowerCase()] ?? 'info';
}

/* ── Sort ── */

export const VOUCHER_SORT_OPTIONS: ReadonlyArray<{ value: VoucherSortBy; label: string }> = [
  { value: VoucherSortBy.Number, label: 'رقم السند' },
  { value: VoucherSortBy.Date, label: 'التاريخ' },
];
