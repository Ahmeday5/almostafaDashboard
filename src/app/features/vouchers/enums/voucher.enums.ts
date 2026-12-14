/**
 * Voucher enums.
 *
 * Reads (`GET /dashboard/vouchers`) serialize enums as their string names —
 * these are for logic only; every label shown to the user comes from the
 * backend's `*Ar` fields. Writes (`POST` / `PUT`) take the numeric codes.
 */

/** Wire value of `type` on list / detail responses. */
export enum VoucherType {
  Receipt = 'Receipt',
  Payment = 'Payment',
}

/** Numeric `type` accepted by `POST /dashboard/vouchers`. */
export enum VoucherTypeCode {
  Receipt = 1,
  Payment = 2,
}

/** Wire value of `referenceType` — only the cases the UI branches on. */
export enum ReferenceType {
  Installment = 'Installment',
  /** Manual voucher — the only kind whose counterparty may be changed. */
  Other = 'Other',
}

/** Numeric `relatedPartyType` accepted by `POST` / `PUT /dashboard/vouchers`. */
export enum RelatedPartyTypeCode {
  Customer = 1,
  Supplier = 2,
  /** Company account — carries no `relatedPartyId`. */
  Other = 3,
  Representative = 4,
  Shareholder = 5,
  SubAccount = 6,
}

/** Server-side ordering of `GET /dashboard/vouchers` (`sortBy`). */
export enum VoucherSortBy {
  /** Default — highest voucher number first. */
  Number = '',
  /** Newest date first. */
  Date = 'date',
}
