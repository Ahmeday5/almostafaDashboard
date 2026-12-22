import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { API_ENDPOINTS } from '../../../core/constants/api-endpoints.const';
import { PagedResponse } from '../../../core/models/api-response.model';
import {
  withCache,
  withCacheBypass,
  withCacheInvalidate,
  withInlineHandling,
  withSkipLoader,
} from '../../../core/http/http-context.tokens';
import { toList, toPaged } from '../../../core/utils/api-list.util';
import {
  CompanyBalanceTransaction,
  CompanyBalanceTransactionPayload,
  CompanyBalanceTransactionSource,
  ConsolidateHistoricalReport,
  CreateShareholderPayload,
  ReconcileHistoricalReport,
  Shareholder,
  ShareholdersQuery,
  ShareholdersSummary,
  UpdateShareholderPayload,
} from '../models/shareholder.model';
import {
  CreateProfitSettlementPayload,
  ProfitSettlement,
  ProfitSettlementPreview,
  ProfitSettlementPreviewQuery,
  ProfitSettlementRow,
  ProfitSettlementsQuery,
  ProfitRoundingFixResult,
} from '../models/profit-settlement.model';
import {
  CapitalizeAllProfitsPayload,
  CapitalizeAllProfitsResult,
  CapitalizeProfitPayload,
  CapitalTransaction,
  CapitalTransactionsQuery,
  CreateCapitalTransactionPayload,
  UpdateCapitalTransactionPayload,
} from '../models/capital-transaction.model';
import {
  ShareholderStatement,
  StatementQuery,
} from '../models/shareholder-statement.model';
import {
  CompanyProfitStatement,
  CompanyProfitStatementQuery,
} from '../models/company-profit-statement.model';
import { ShareholderTreasuryLookup } from '../models/shareholder-treasury-lookup.model';

/**
 * A shareholder's contribution moves capital-treasury money and recomputes
 * every partner's `ownedPercentage`, so writes invalidate both the
 * shareholders list and the treasury scope — balances refetch everywhere.
 */
const SHAREHOLDERS_CACHE_KEY = 'shareholder';
const TREASURY_CACHE_KEY = 'treasur';
/** `dashboard/company-profit-statement` matches neither key above. */
const COMPANY_STATEMENT_CACHE_KEY = 'company-profit-statement';

/** Short TTL: ownership percentages shift whenever any partner is added/removed. */
const SHAREHOLDERS_TTL_MS = 60 * 1000;

@Injectable({ providedIn: 'root' })
export class ShareholdersService {
  private readonly api = inject(ApiService);

  list(query: ShareholdersQuery = {}): Observable<PagedResponse<Shareholder>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.shareholders.base, {
        params: this.toParams(query),
        context: withCache({ ttlMs: SHAREHOLDERS_TTL_MS }),
      })
      .pipe(toPaged<Shareholder>());
  }

  /** User-driven refresh — bypasses the in-memory cache. */
  refresh(query: ShareholdersQuery = {}): Observable<PagedResponse<Shareholder>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.shareholders.base, {
        params: this.toParams(query),
        context: withCacheBypass(withCache({ ttlMs: SHAREHOLDERS_TTL_MS })),
      })
      .pipe(toPaged<Shareholder>());
  }

  getById(id: number): Observable<Shareholder> {
    return this.api.get<Shareholder>(API_ENDPOINTS.shareholders.byId(id), {
      context: withCache({ ttlMs: SHAREHOLDERS_TTL_MS }),
    });
  }

  create(payload: CreateShareholderPayload): Observable<Shareholder> {
    return this.api.post<Shareholder>(
      API_ENDPOINTS.shareholders.base,
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([SHAREHOLDERS_CACHE_KEY, TREASURY_CACHE_KEY]),
        ),
      },
    );
  }

  update(
    id: number,
    payload: UpdateShareholderPayload,
  ): Observable<Shareholder> {
    return this.api.put<Shareholder>(
      API_ENDPOINTS.shareholders.byId(id),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([SHAREHOLDERS_CACHE_KEY, TREASURY_CACHE_KEY]),
        ),
      },
    );
  }

  delete(id: number): Observable<{ message: string }> {
    return this.api.delete<{ message: string }>(
      API_ENDPOINTS.shareholders.byId(id),
      {
        context: withInlineHandling(
          withCacheInvalidate([SHAREHOLDERS_CACHE_KEY, TREASURY_CACHE_KEY]),
        ),
      },
    );
  }

  // ─────────────── summary + company balance ───────────────

  /** Headline totals — `totalIncludingCompany` drives the list header. */
  summary(force = false): Observable<ShareholdersSummary> {
    const cache = withCache({ ttlMs: SHAREHOLDERS_TTL_MS });
    return this.api.get<ShareholdersSummary>(API_ENDPOINTS.shareholders.summary, {
      context: force ? withCacheBypass(cache) : cache,
    });
  }

  /**
   * Direct deposit/withdrawal on the company balance, moving real cash in/out
   * of the chosen treasury. Writes on this resource shift the company balance,
   * every ownership % and a treasury balance — so they invalidate both scopes.
   */
  createCompanyBalanceTransaction(
    payload: CompanyBalanceTransactionPayload,
  ): Observable<CompanyBalanceTransaction> {
    return this.api.post<CompanyBalanceTransaction>(
      API_ENDPOINTS.shareholders.companyBalanceTransactions,
      payload,
      { context: this.companyBalanceWriteContext() },
    );
  }

  /**
   * See {@link CompanyBalanceTransactionPayload} for the PUT null semantics.
   * `source` is the statement line's origin — mandatory for `Transfer` rows,
   * whose ids live in a different table than vouchers.
   */
  updateCompanyBalanceTransaction(
    id: number,
    source: CompanyBalanceTransactionSource,
    payload: CompanyBalanceTransactionPayload,
  ): Observable<CompanyBalanceTransaction> {
    return this.api.put<CompanyBalanceTransaction>(
      API_ENDPOINTS.shareholders.companyBalanceTransactionById(id),
      payload,
      { params: { source }, context: this.companyBalanceWriteContext() },
    );
  }

  /** Reverses the operation's effect on the company balance and on its treasury. */
  deleteCompanyBalanceTransaction(
    id: number,
    source: CompanyBalanceTransactionSource,
  ): Observable<{ message: string }> {
    return this.api.delete<{ message: string }>(
      API_ENDPOINTS.shareholders.companyBalanceTransactionById(id),
      { params: { source }, context: this.companyBalanceWriteContext() },
    );
  }

  private companyBalanceWriteContext() {
    return withInlineHandling(
      withCacheInvalidate([
        SHAREHOLDERS_CACHE_KEY,
        TREASURY_CACHE_KEY,
        COMPANY_STATEMENT_CACHE_KEY,
      ]),
    );
  }

  /**
   * Admin maintenance: merges legacy per-profit company-share rows into
   * consolidated vouchers. Idempotent — safe to run again.
   */
  consolidateHistoricalCompanyBalance(): Observable<ConsolidateHistoricalReport> {
    return this.api.post<ConsolidateHistoricalReport>(
      API_ENDPOINTS.shareholders.companyBalanceConsolidate,
      {},
      { context: this.companyBalanceWriteContext() },
    );
  }

  /** One-time admin migration: returns legacy company cash to the operating treasuries. */
  reconcileHistoricalCompanyBalance(): Observable<ReconcileHistoricalReport> {
    return this.api.post<ReconcileHistoricalReport>(
      API_ENDPOINTS.shareholders.companyBalanceReconcile,
      {},
      {
        context: withInlineHandling(
          withCacheInvalidate([SHAREHOLDERS_CACHE_KEY, TREASURY_CACHE_KEY]),
        ),
      },
    );
  }

  private toParams(query: ShareholdersQuery): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      search: query.search?.trim() || undefined,
    };
  }

  // ─────────────── profit settlements ───────────────

  /**
   * Dry-run of the next distribution. Never cached (it must reflect the live
   * profits balance) and runs without the global loader so the modal can show
   * its own spinner. `lines` is paginated/searchable server-side; the totals
   * stay whole-population regardless of `query`.
   */
  previewSettlement(
    query: ProfitSettlementPreviewQuery = {},
  ): Observable<ProfitSettlementPreview> {
    return this.api.get<ProfitSettlementPreview>(
      API_ENDPOINTS.shareholders.profitSettlementPreview,
      {
        params: this.toPreviewParams(query),
        context: withSkipLoader(),
      },
    );
  }

  private toPreviewParams(
    query: ProfitSettlementPreviewQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      search: query.search?.trim() || undefined,
    };
  }

  /**
   * Executes the distribution as a ledger-only entry (no cash leaves any
   * treasury). Invalidates shareholders (profit totals) and treasury scopes.
   */
  settleProfits(
    payload: CreateProfitSettlementPayload,
  ): Observable<ProfitSettlement> {
    return this.api.post<ProfitSettlement>(
      API_ENDPOINTS.shareholders.profitSettlement,
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([
            SHAREHOLDERS_CACHE_KEY,
            TREASURY_CACHE_KEY,
            COMPANY_STATEMENT_CACHE_KEY,
          ]),
        ),
      },
    );
  }

  /**
   * Admin maintenance: books sub-1.00 rounding residue left in the profits
   * treasury against the company balance. Idempotent; amounts ≥ 1.00 are
   * left untouched and returned as `NeedsReview`.
   */
  fixSettlementRounding(): Observable<ProfitRoundingFixResult> {
    return this.api.post<ProfitRoundingFixResult>(
      API_ENDPOINTS.shareholders.profitSettlementFixRounding,
      {},
      {
        context: withInlineHandling(
          withCacheInvalidate([
            SHAREHOLDERS_CACHE_KEY,
            TREASURY_CACHE_KEY,
            COMPANY_STATEMENT_CACHE_KEY,
          ]),
        ),
      },
    );
  }

  listSettlements(
    query: ProfitSettlementsQuery = {},
  ): Observable<PagedResponse<ProfitSettlementRow>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.shareholders.profitSettlements, {
        params: this.toSettlementParams(query),
        context: withCache({ ttlMs: SHAREHOLDERS_TTL_MS }),
      })
      .pipe(toPaged<ProfitSettlementRow>());
  }

  refreshSettlements(
    query: ProfitSettlementsQuery = {},
  ): Observable<PagedResponse<ProfitSettlementRow>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.shareholders.profitSettlements, {
        params: this.toSettlementParams(query),
        context: withCacheBypass(withCache({ ttlMs: SHAREHOLDERS_TTL_MS })),
      })
      .pipe(toPaged<ProfitSettlementRow>());
  }

  getSettlement(id: number): Observable<ProfitSettlement> {
    return this.api.get<ProfitSettlement>(
      API_ENDPOINTS.shareholders.profitSettlementById(id),
      { context: withCache({ ttlMs: SHAREHOLDERS_TTL_MS }) },
    );
  }

  private toSettlementParams(
    query: ProfitSettlementsQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
    };
  }

  // ─────────────── capital movements ───────────────

  /**
   * Rolls part of a shareholder's accrued profit into their capital. A
   * ledger-only entry (no cash moves) that still shifts capital/profit figures
   * everywhere, so it invalidates both scopes.
   */
  capitalizeProfit(
    shareholderId: number,
    payload: CapitalizeProfitPayload,
  ): Observable<CapitalTransaction> {
    return this.api.post<CapitalTransaction>(
      API_ENDPOINTS.shareholders.capitalizeProfit(shareholderId),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([SHAREHOLDERS_CACHE_KEY, TREASURY_CACHE_KEY]),
        ),
      },
    );
  }

  /**
   * Rolls every shareholder's AccruedProfit into their capital in one shot.
   * Invalidates both shareholders and treasury scopes (balances + percentages shift).
   */
  capitalizeAllProfits(
    payload: CapitalizeAllProfitsPayload,
  ): Observable<CapitalizeAllProfitsResult> {
    return this.api.post<CapitalizeAllProfitsResult>(
      API_ENDPOINTS.shareholders.capitalizeAllProfits,
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([
            SHAREHOLDERS_CACHE_KEY,
            TREASURY_CACHE_KEY,
            COMPANY_STATEMENT_CACHE_KEY,
          ]),
        ),
      },
    );
  }

  /**
   * Records a deposit (`Receipt`) or withdrawal (`Payment`) against a
   * shareholder's capital, moving money in/out of the chosen treasury.
   * Recomputes every partner's ownership %, so both scopes are invalidated.
   */
  createCapitalTransaction(
    shareholderId: number,
    payload: CreateCapitalTransactionPayload,
  ): Observable<CapitalTransaction> {
    return this.api.post<CapitalTransaction>(
      API_ENDPOINTS.shareholders.capitalTransactions(shareholderId),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([SHAREHOLDERS_CACHE_KEY, TREASURY_CACHE_KEY]),
        ),
      },
    );
  }

  /**
   * Edits a previously recorded deposit/withdrawal in place (not available for
   * profit-capitalisation rows). Recomputes ownership %, so both scopes are invalidated.
   */
  updateCapitalTransaction(
    shareholderId: number,
    transactionId: number,
    payload: UpdateCapitalTransactionPayload,
  ): Observable<CapitalTransaction> {
    return this.api.put<CapitalTransaction>(
      API_ENDPOINTS.shareholders.capitalTransactionById(shareholderId, transactionId),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([SHAREHOLDERS_CACHE_KEY, TREASURY_CACHE_KEY]),
        ),
      },
    );
  }

  /**
   * Deletes a previously recorded deposit/withdrawal (not available for
   * profit-capitalisation rows). Recomputes ownership %, so both scopes are invalidated.
   */
  deleteCapitalTransaction(
    shareholderId: number,
    transactionId: number,
  ): Observable<{ message: string }> {
    return this.api.delete<{ message: string }>(
      API_ENDPOINTS.shareholders.capitalTransactionById(shareholderId, transactionId),
      {
        context: withInlineHandling(
          withCacheInvalidate([SHAREHOLDERS_CACHE_KEY, TREASURY_CACHE_KEY]),
        ),
      },
    );
  }

  listCapitalTransactions(
    shareholderId: number,
    query: CapitalTransactionsQuery = {},
  ): Observable<PagedResponse<CapitalTransaction>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.shareholders.capitalTransactions(shareholderId), {
        params: this.toCapitalTxParams(query),
        context: withCache({ ttlMs: SHAREHOLDERS_TTL_MS }),
      })
      .pipe(toPaged<CapitalTransaction>());
  }

  refreshCapitalTransactions(
    shareholderId: number,
    query: CapitalTransactionsQuery = {},
  ): Observable<PagedResponse<CapitalTransaction>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.shareholders.capitalTransactions(shareholderId), {
        params: this.toCapitalTxParams(query),
        context: withCacheBypass(withCache({ ttlMs: SHAREHOLDERS_TTL_MS })),
      })
      .pipe(toPaged<CapitalTransaction>());
  }

  private toCapitalTxParams(
    query: CapitalTransactionsQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      classificationId: query.classificationId ?? undefined,
    };
  }

  // ─────────────── shareholder statement ───────────────

  getStatement(
    shareholderId: number,
    query: StatementQuery = {},
  ): Observable<ShareholderStatement> {
    return this.api.get<ShareholderStatement>(
      API_ENDPOINTS.shareholders.statement(shareholderId),
      {
        params: this.toStatementParams(query),
        context: withCache({ ttlMs: SHAREHOLDERS_TTL_MS }),
      },
    );
  }

  refreshStatement(
    shareholderId: number,
    query: StatementQuery = {},
  ): Observable<ShareholderStatement> {
    return this.api.get<ShareholderStatement>(
      API_ENDPOINTS.shareholders.statement(shareholderId),
      {
        params: this.toStatementParams(query),
        context: withCacheBypass(withCache({ ttlMs: SHAREHOLDERS_TTL_MS })),
      },
    );
  }

  private toStatementParams(query: StatementQuery): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      ...(query.fromDate ? { fromDate: query.fromDate } : {}),
      ...(query.toDate ? { toDate: query.toDate } : {}),
      ...(query.transactionType ? { transactionType: query.transactionType } : {}),
      ...(query.classificationId ? { classificationId: query.classificationId } : {}),
    };
  }

  // ─────────────── company profit statement ───────────────

  getCompanyProfitStatement(
    query: CompanyProfitStatementQuery = {},
  ): Observable<CompanyProfitStatement> {
    return this.api.get<CompanyProfitStatement>(
      API_ENDPOINTS.shareholders.companyProfitStatement,
      {
        params: this.toCompanyStatementParams(query),
        context: withCache({ ttlMs: SHAREHOLDERS_TTL_MS }),
      },
    );
  }

  refreshCompanyProfitStatement(
    query: CompanyProfitStatementQuery = {},
  ): Observable<CompanyProfitStatement> {
    return this.api.get<CompanyProfitStatement>(
      API_ENDPOINTS.shareholders.companyProfitStatement,
      {
        params: this.toCompanyStatementParams(query),
        context: withCacheBypass(withCache({ ttlMs: SHAREHOLDERS_TTL_MS })),
      },
    );
  }

  private toCompanyStatementParams(
    query: CompanyProfitStatementQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      ...(query.fromDate ? { fromDate: query.fromDate } : {}),
      ...(query.toDate ? { toDate: query.toDate } : {}),
    };
  }

  // ─────────────── treasuries lookup (unfiltered — includes profit/rep treasuries) ───────────────

  /** Every treasury, for the shareholder-area treasury pickers (capitalize/distribute/capital). */
  treasuriesLookup(): Observable<ShareholderTreasuryLookup[]> {
    return this.api
      .get<unknown>(API_ENDPOINTS.shareholders.treasuriesLookup, {
        context: withCache({ ttlMs: SHAREHOLDERS_TTL_MS }),
      })
      .pipe(toList<ShareholderTreasuryLookup>());
  }
}
