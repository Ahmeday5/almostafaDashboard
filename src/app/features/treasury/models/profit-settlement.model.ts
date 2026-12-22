/**
 * Profit settlement (تسوية/توزيع الأرباح) — distributes the balance of the
 * profits treasury across shareholders, proportional to each one's ownership,
 * issuing a payment voucher per shareholder.
 *
 * Shapes mirror the `dashboard/shareholders/profit-settlement[s]` endpoints.
 */

/** One shareholder's slice of a distribution (preview or executed). */
export interface ProfitSettlementLine {
  shareholderId: number;
  shareholderName: string;
  contributedAmount: number;
  /** Share of the distributed total (%). */
  percentage: number;
  /** Total AccruedProfit for this shareholder (what leaves the profits treasury). */
  amount: number;
  /** Percentage of `amount` that goes to the company's profits treasury. */
  companyPercentage: number;
  /** Portion of `amount` that goes to the company → company profits treasury ↑. */
  companyShare: number;
  /** Portion of `amount` added to this shareholder's capital treasury. */
  shareholderShare: number;
  /** Issued only once the settlement is executed — absent/empty in the preview. */
  voucherNumber?: string;
}

/** Paged `lines` block inside the preview response. */
export interface ProfitSettlementPreviewLines {
  pageIndex: number;
  pageSize: number;
  count: number;
  totalPages: number;
  data: ProfitSettlementLine[];
}

/**
 * `GET /profit-settlement/preview` — the profits treasury to draw from plus a
 * dry-run of how the *current* profit balance would be split. `lines.data` is
 * empty (and `totalAmount` is 0) when there's nothing to distribute. Totals
 * (`totalAmount`/`totalShareholdersShare`/`totalCompanyShare`) reflect every
 * shareholder regardless of `search`/pagination.
 */
export interface ProfitSettlementPreview {
  profitsTreasuryId: number;
  profitsTreasuryName: string;
  /** Total AccruedProfit across all shareholders (whole amount leaving profits treasury). */
  totalAmount: number;
  /** Sum of all shareholderShare values — what actually flows into shareholders' capital. */
  totalShareholdersShare: number;
  /** Sum of all companyShare values — what flows into the company's profits treasury. */
  totalCompanyShare: number;
  /**
   * Company's pending cut of profits on its own balance — posted with the next
   * capitalisation/distribution. Absent on older backend builds.
   */
  companyOwnProfit?: number;
  lines: ProfitSettlementPreviewLines;
}

/** Query parameters for `GET /profit-settlement/preview`. */
export interface ProfitSettlementPreviewQuery {
  pageIndex?: number;
  pageSize?: number;
  search?: string;
}

/**
 * `POST /profit-settlement` body. The settlement is a ledger-only entry — no
 * cash moves, so no treasury is sent.
 */
export interface CreateProfitSettlementPayload {
  /** `yyyy-MM-dd` — calendar date, not a timestamp. */
  date: string;
  notes: string;
}

/**
 * Full settlement record — returned by both the POST response and
 * `GET /profit-settlements/{id}`. `treasuryBalanceAfter` is present only on
 * the POST response (the treasury is drained to zero on success).
 */
export interface ProfitSettlement extends CompanyProfitPosting {
  id: number;
  settlementDate: string;
  profitsTreasuryId: number;
  profitsTreasuryName: string;
  totalAmount: number;
  treasuryBalanceAfter?: number;
  notes: string | null;
  lines: ProfitSettlementLine[];
}

/**
 * Company side of a capitalisation/distribution: a single voucher (no
 * shareholder) carrying the company's cut of shareholders' profits plus its
 * own pending profit. It is a `Payment` voucher when the net is a loss.
 * Total posted to the company balance = `totalCompanyShare + companyOwnProfit`.
 */
export interface CompanyProfitPosting {
  totalCompanyShare?: number;
  companyOwnProfit?: number;
  companyVoucherNumber?: string | null;
}

/** Row shape returned by `GET /profit-settlements` (paged). */
export interface ProfitSettlementRow {
  id: number;
  settlementDate: string;
  profitsTreasuryName: string;
  totalAmount: number;
  shareholdersCount: number;
  notes: string | null;
}

/** Query parameters for the paginated settlements history. */
export interface ProfitSettlementsQuery {
  pageIndex?: number;
  pageSize?: number;
}

/* ─────────────── fix-rounding (POST profit-settlement/fix-rounding) ─────────────── */

export type ProfitRoundingFixStatus = 'NothingToFix' | 'Fixed' | 'NeedsReview';

/** A pending amount left in the profits treasury; `shareholderId = null` is the company. */
export interface ProfitRoundingResidual {
  shareholderId: number | null;
  name: string;
  amount: number;
}

export interface ProfitRoundingFixResult {
  applied: boolean;
  status: ProfitRoundingFixStatus;
  /** Arabic, server-provided. */
  message: string;
  profitsTreasuryBefore: number;
  profitsTreasuryAfter: number;
  /** Signed — negative means it was taken from the company balance. */
  adjustmentAmount: number;
  voucherNumber: string | null;
  residuals: ProfitRoundingResidual[];
}
