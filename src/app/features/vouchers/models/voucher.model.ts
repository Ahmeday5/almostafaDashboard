import {
  RelatedPartyTypeCode,
  VoucherSortBy,
  VoucherType,
  VoucherTypeCode,
} from '../enums/voucher.enums';

/**
 * One row of `GET /dashboard/vouchers` — also the response of `POST` and
 * `PUT /dashboard/vouchers[/{id}]`.
 *
 * `type`, `partyType` and `referenceType` are English wire names for logic
 * only; the UI always renders their `*Ar` counterparts.
 */
export interface VoucherDto {
  id: number;
  voucherNumber: string;
  type: VoucherType;
  typeAr: string;
  amount: number;
  /** ISO timestamp (sometimes date-only, e.g. `2026-07-03T00:00:00`). */
  date: string;
  treasuryName: string | null;
  partyType: string | null;
  partyTypeAr: string | null;
  partyId: number | null;
  partyName: string | null;
  referenceType: string | null;
  referenceTypeAr: string | null;
  referenceId: number | null;
  notes: string | null;
  /** Consolidated posting (e.g. profit capitalization across shareholders). */
  isGroup: boolean;
  groupId: number | string | null;
  groupLines: VoucherGroupLine[] | null;
  canEdit: boolean;
  canDelete: boolean;
  /** Why the voucher can't be edited/deleted here (shown when both flags are false). */
  editHint: string | null;
}

/** One member voucher of a grouped (`isGroup`) row. */
export interface VoucherGroupLine {
  voucherId: number;
  voucherNumber: string;
  typeAr: string;
  amount: number;
  treasuryName: string | null;
  partyTypeAr: string | null;
  partyName: string | null;
}

/**
 * Full voucher record returned by `GET /dashboard/vouchers/{id}` — used to
 * pre-populate the edit form (treasury id) and for installment allocations.
 */
export interface VoucherDetailDto {
  id: number;
  voucherNumber: string;
  type: VoucherType;
  amount: number;
  date: string;
  treasuryId: number;
  treasuryName: string;
  relatedPartyType: string | number | null;
  relatedPartyId: number | null;
  relatedPartyName: string | null;
  referenceType: string | null;
  referenceId: number | null;
  installmentId: number | null;
  notes: string | null;
  /** Installment vouchers only: how the amount was split across installments. */
  installmentAllocations?: VoucherInstallmentAllocation[];
}

export interface VoucherInstallmentAllocation {
  installmentId: number;
  sequence: number;
  amount: number;
}

/**
 * `POST /dashboard/vouchers` body. `relatedPartyId` is `null` for the company
 * account (`Other`). `date` is a calendar date (`yyyy-MM-dd`).
 */
export interface CreateVoucherPayload {
  type: VoucherTypeCode;
  amount: number;
  treasuryId: number;
  date: string;
  relatedPartyType: RelatedPartyTypeCode;
  relatedPartyId: number | null;
  notes: string;
  /** Shareholder vouchers only — optional capital classification. */
  capitalClassificationId?: number | null;
  /**
   * Required when `treasuryId` is the profits treasury: the regular treasury
   * the cash enters (Receipt) or leaves (Payment). Ignored otherwise.
   */
  cashTreasuryId?: number | null;
}

/**
 * `PUT /dashboard/vouchers/{id}` body. Party fields are honoured for manual
 * (`referenceType = "Other"`) vouchers only; the server ignores them otherwise.
 */
export interface UpdateVoucherPayload {
  amount: number;
  treasuryId: number;
  date: string;
  relatedPartyType: RelatedPartyTypeCode | null;
  relatedPartyId: number | null;
  notes: string;
  /** Profits-treasury vouchers only — moves the cash leg to another treasury. */
  cashTreasuryId?: number | null;
}

/** Query parameters supported by `GET /dashboard/vouchers`. */
export interface VouchersQuery {
  pageIndex?: number;
  pageSize?: number;
  type?: VoucherType | '';
  /** Free-text search over voucher number / party name. */
  search?: string;
  sortBy?: VoucherSortBy;
}

/** One hit of `GET /dashboard/vouchers/parties`. */
export interface VoucherParty {
  type: RelatedPartyTypeCode;
  typeAr: string;
  id: number;
  name: string;
  phone: string | null;
}

export interface VoucherPartiesQuery {
  search?: string;
  type?: RelatedPartyTypeCode | null;
}
