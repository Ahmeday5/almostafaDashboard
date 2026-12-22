import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import {
  Treasury,
  CreateTreasuryPayload,
  UpdateTreasuryPayload,
  CreateTreasuryTransferPayload,
  UpdateTreasuryTransferPayload,
  TreasuryTransfer,
  TreasuryTransfersQuery,
  TreasuryOperation,
  TreasuryOperationsQuery,
  UpdateTreasuryOperationPayload,
  ProfitsScreen,
  ProfitsScreenQuery,
} from '../models/treasury.model';
import {
  ApiResult,
  PagedResponse,
} from '../../../core/models/api-response.model';
import { ApiService } from '../../../core/services/api.service';
import { API_ENDPOINTS } from '../../../core/constants/api-endpoints.const';
import {
  withCache,
  withCacheBypass,
  withCacheInvalidate,
  withInlineHandling,
} from '../../../core/http/http-context.tokens';
import { toList, toPaged } from '../../../core/utils/api-list.util';
import { TreasuryLookupItem } from '../models/treasury-lookup.model';
import { normalizeTreasuryLookup } from '../utils/treasury-lookup.util';

const TREASURY_CACHE_KEY = 'treasur';
const TREASURY_TTL_MS = 15 * 60 * 1000;

/** Transfer/operation edits & deletes move balances — also drop the dashboard balance cards. */
const BALANCE_INVALIDATE_KEYS = [
  TREASURY_CACHE_KEY,
  'financial-separation',
  'home-summary',
  'balance-check',
] as const;

@Injectable({ providedIn: 'root' })
export class TreasuryService {
  private readonly api = inject(ApiService);

  list(): Observable<Treasury[]> {
    return this.api
      .get<unknown>(API_ENDPOINTS.treasuries.base, {
        context: withCache({ ttlMs: TREASURY_TTL_MS }),
      })
      .pipe(toList<Treasury>());
  }

  /** Force-refresh the list, bypassing any cached entry. */
  refreshList(): Observable<Treasury[]> {
    return this.api
      .get<unknown>(API_ENDPOINTS.treasuries.base, {
        context: withCacheBypass(withCache({ ttlMs: TREASURY_TTL_MS })),
      })
      .pipe(toList<Treasury>());
  }

  /**
   * Treasuries the current user may pick, scoped server-side (representatives
   * also get every treasury shared with all representatives). Use as-is —
   * never filter it by representative on the client.
   */
  lookup(): Observable<TreasuryLookupItem[]> {
    return this.api
      .get<unknown>(API_ENDPOINTS.treasuries.lookup, {
        context: withCache({ ttlMs: TREASURY_TTL_MS }),
      })
      .pipe(
        toList<Partial<TreasuryLookupItem>>(),
        map((rows) => rows.map(normalizeTreasuryLookup)),
      );
  }

  /** Admin-only: {@link lookup} plus the profits treasury (`type = Profits`). */
  lookupWithProfits(): Observable<TreasuryLookupItem[]> {
    return this.api
      .get<unknown>(`${API_ENDPOINTS.treasuries.lookup}?includeProfitsTreasury=true`, {
        context: withCache({ ttlMs: TREASURY_TTL_MS }),
      })
      .pipe(
        toList<Partial<TreasuryLookupItem>>(),
        map((rows) => rows.map(normalizeTreasuryLookup)),
      );
  }

  getById(id: number): Observable<Treasury> {
    return this.api.get<Treasury>(API_ENDPOINTS.treasuries.byId(id), {
      context: withCache({ ttlMs: TREASURY_TTL_MS }),
    });
  }

  create(payload: CreateTreasuryPayload): Observable<Treasury> {
    return this.api.post<Treasury>(API_ENDPOINTS.treasuries.base, payload, {
      context: withInlineHandling(withCacheInvalidate([TREASURY_CACHE_KEY])),
    });
  }

  update(id: number, payload: UpdateTreasuryPayload): Observable<Treasury> {
    return this.api.put<Treasury>(API_ENDPOINTS.treasuries.byId(id), payload, {
      context: withInlineHandling(withCacheInvalidate([TREASURY_CACHE_KEY])),
    });
  }

  delete(id: number): Observable<{ message: string }> {
    return this.api.delete<{ message: string }>(
      API_ENDPOINTS.treasuries.byId(id),
      {
        context: withCacheInvalidate([TREASURY_CACHE_KEY]),
      },
    );
  }

  // ─────────────── transfers ───────────────

  listTransfers(
    query: TreasuryTransfersQuery = {},
  ): Observable<PagedResponse<TreasuryTransfer>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.treasuries.transfers, {
        params: this.toTransferParams(query),
        context: withCache({ ttlMs: TREASURY_TTL_MS }),
      })
      .pipe(toPaged<TreasuryTransfer>());
  }

  refreshTransfers(
    query: TreasuryTransfersQuery = {},
  ): Observable<PagedResponse<TreasuryTransfer>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.treasuries.transfers, {
        params: this.toTransferParams(query),
        context: withCacheBypass(withCache({ ttlMs: TREASURY_TTL_MS })),
      })
      .pipe(toPaged<TreasuryTransfer>());
  }

  /**
   * Records a money movement between two treasuries. Invalidates the
   * `treasury` cache scope so balances on every page re-fetch.
   */
  createTransfer(
    payload: CreateTreasuryTransferPayload,
  ): Observable<TreasuryTransfer> {
    return this.api.post<TreasuryTransfer>(
      API_ENDPOINTS.treasuries.transfers,
      payload,
      {
        context: withInlineHandling(withCacheInvalidate([TREASURY_CACHE_KEY])),
      },
    );
  }

  /**
   * Edits a transfer — the server reverses the old legs and re-posts the new
   * ones, so every balance-bearing view (treasuries, operations, dashboard
   * cards) is invalidated.
   */
  updateTransfer(
    id: number,
    payload: UpdateTreasuryTransferPayload,
  ): Observable<ApiResult<TreasuryTransfer>> {
    return this.api.putWithMessage<TreasuryTransfer>(
      API_ENDPOINTS.treasuries.transferById(id),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate(BALANCE_INVALIDATE_KEYS),
        ),
      },
    );
  }

  /** Deletes a transfer, moving the amount back from target to source. */
  deleteTransfer(id: number): Observable<ApiResult<unknown>> {
    return this.api.deleteWithMessage<unknown>(
      API_ENDPOINTS.treasuries.transferById(id),
      {
        context: withInlineHandling(
          withCacheInvalidate(BALANCE_INVALIDATE_KEYS),
        ),
      },
    );
  }

  private toTransferParams(
    query: TreasuryTransfersQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      fromTreasuryId: query.fromTreasuryId || undefined,
      toTreasuryId: query.toTreasuryId || undefined,
      from: query.from || undefined,
      to: query.to || undefined,
    };
  }

  // ─────────────── operations ───────────────

  listOperations(
    query: TreasuryOperationsQuery = {},
  ): Observable<PagedResponse<TreasuryOperation>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.treasuries.operations, {
        params: this.toOperationsParams(query),
        context: withCache({ ttlMs: TREASURY_TTL_MS }),
      })
      .pipe(toPaged<TreasuryOperation>());
  }

  refreshOperations(
    query: TreasuryOperationsQuery = {},
  ): Observable<PagedResponse<TreasuryOperation>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.treasuries.operations, {
        params: this.toOperationsParams(query),
        context: withCacheBypass(withCache({ ttlMs: TREASURY_TTL_MS })),
      })
      .pipe(toPaged<TreasuryOperation>());
  }

  /** Edits a manual operation — the server re-posts its effect on the treasury balance. */
  updateOperation(
    id: number,
    payload: UpdateTreasuryOperationPayload,
  ): Observable<ApiResult<TreasuryOperation>> {
    return this.api.putWithMessage<TreasuryOperation>(
      API_ENDPOINTS.treasuries.operationById(id),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate(BALANCE_INVALIDATE_KEYS),
        ),
      },
    );
  }

  /** Deletes a manual operation, reversing its effect on the treasury balance. */
  deleteOperation(id: number): Observable<ApiResult<unknown>> {
    return this.api.deleteWithMessage<unknown>(
      API_ENDPOINTS.treasuries.operationById(id),
      {
        context: withInlineHandling(
          withCacheInvalidate(BALANCE_INVALIDATE_KEYS),
        ),
      },
    );
  }

  private toOperationsParams(
    query: TreasuryOperationsQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      treasuryId: query.treasuryId || undefined,
      from: query.from || undefined,
      to: query.to || undefined,
    };
  }

  // ─────────────── profits screen ───────────────

  /**
   * Whole profits screen in one payload. Errors are left to the caller
   * (inline error state + retry), so the global toast/loader are skipped.
   */
  profitsScreen(
    query: ProfitsScreenQuery = {},
    bypassCache = false,
  ): Observable<ProfitsScreen> {
    const cache = withCache({ ttlMs: TREASURY_TTL_MS }, withInlineHandling());
    return this.api.get<ProfitsScreen>(API_ENDPOINTS.treasuries.monthlyProfits, {
      params: {
        year: query.year || undefined,
        representativeId: query.representativeId ?? undefined,
      },
      context: bypassCache ? withCacheBypass(cache) : cache,
    });
  }
}
