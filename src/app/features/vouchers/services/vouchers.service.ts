import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { API_ENDPOINTS } from '../../../core/constants/api-endpoints.const';
import {
  withCache,
  withCacheBypass,
  withCacheInvalidate,
  withInlineHandling,
} from '../../../core/http/http-context.tokens';
import { PagedResponse } from '../../../core/models/api-response.model';
import {
  CreateVoucherPayload,
  UpdateVoucherPayload,
  VoucherDetailDto,
  VoucherDto,
  VoucherPartiesQuery,
  VoucherParty,
  VouchersQuery,
} from '../models/voucher.model';
import { toPartyTypeCode } from '../constants/voucher-labels';

/**
 * A voucher write moves treasury money and may touch client / supplier /
 * shareholder / sub-account balances — invalidate every scope that renders them.
 */
const VOUCHERS_CACHE_KEYS = [
  'vouchers',
  'treasur',
  'installment',
  'client',
  'supplier',
  'shareholder',
  'sub-account',
] as const;

/**
 * Vouchers list churns whenever a treasury / invoice / installment payment is
 * recorded — keep the TTL short so users don't see stale rows after a write.
 */
const VOUCHERS_TTL_MS = 60 * 1000;

@Injectable({ providedIn: 'root' })
export class VouchersService {
  private readonly api = inject(ApiService);

  list(query: VouchersQuery = {}, force = false): Observable<PagedResponse<VoucherDto>> {
    const cache = withCache({ ttlMs: VOUCHERS_TTL_MS });
    return this.api.get<PagedResponse<VoucherDto>>(API_ENDPOINTS.dashboard.vouchers, {
      params: this.toParams(query),
      context: force ? withCacheBypass(cache) : cache,
    });
  }

  /** User-driven refresh — bypasses the in-memory cache. */
  refresh(query: VouchersQuery = {}): Observable<PagedResponse<VoucherDto>> {
    return this.list(query, true);
  }

  /** Full voucher record — used to pre-populate the edit form with IDs. */
  getById(id: number): Observable<VoucherDetailDto> {
    return this.api.get<VoucherDetailDto>(API_ENDPOINTS.dashboard.voucherById(id));
  }

  /**
   * Unified counterparty search. Without `type` the server spans clients,
   * suppliers, shareholders, sub-accounts and representatives (scoped to the
   * caller's role).
   */
  searchParties(query: VoucherPartiesQuery): Observable<VoucherParty[]> {
    return this.api
      .get<VoucherParty[] | null>(API_ENDPOINTS.dashboard.voucherParties, {
        params: {
          search: query.search?.trim() || undefined,
          type: query.type ?? undefined,
        },
      })
      .pipe(
        map((rows) =>
          (rows ?? []).map((p) => ({ ...p, type: toPartyTypeCode(p.type) ?? p.type })),
        ),
      );
  }

  create(payload: CreateVoucherPayload): Observable<VoucherDto> {
    return this.api.post<VoucherDto>(API_ENDPOINTS.dashboard.vouchers, payload, {
      context: withInlineHandling(withCacheInvalidate([...VOUCHERS_CACHE_KEYS])),
    });
  }

  update(id: number, payload: UpdateVoucherPayload): Observable<VoucherDto> {
    return this.api.put<VoucherDto>(API_ENDPOINTS.dashboard.voucherById(id), payload, {
      context: withInlineHandling(withCacheInvalidate([...VOUCHERS_CACHE_KEYS])),
    });
  }

  /** Deletes a voucher; the server reverses its effect on treasury and balances. */
  delete(id: number): Observable<unknown> {
    return this.api.delete<unknown>(API_ENDPOINTS.dashboard.voucherById(id), {
      context: withInlineHandling(withCacheInvalidate([...VOUCHERS_CACHE_KEYS])),
    });
  }

  private toParams(query: VouchersQuery): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      type: query.type || undefined,
      search: query.search?.trim() || undefined,
      sortBy: query.sortBy || undefined,
    };
  }
}
