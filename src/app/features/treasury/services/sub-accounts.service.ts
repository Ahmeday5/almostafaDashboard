import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { API_ENDPOINTS } from '../../../core/constants/api-endpoints.const';
import {
  ApiResult,
  PagedResponse,
} from '../../../core/models/api-response.model';
import {
  withCache,
  withCacheBypass,
  withCacheInvalidate,
  withInlineHandling,
} from '../../../core/http/http-context.tokens';
import { asPaged, toPaged } from '../../../core/utils/api-list.util';
import {
  CreateSubAccountTransferPayload,
  CreateSubAccountVoucherPayload,
  SubAccount,
  SubAccountPayload,
  SubAccountStatement,
  SubAccountStatementQuery,
  SubAccountsQuery,
  SubAccountTransfer,
  SubAccountTransfersQuery,
  SubAccountVoucher,
  SubAccountVouchersQuery,
  UpdateSubAccountTransferPayload,
  UpdateSubAccountVoucherPayload,
} from '../models/sub-account.model';

/**
 * Every write (account CRUD, voucher) recomputes a sub-account balance, so it
 * invalidates the `sub-account` scope — lists, the all-vouchers log and any
 * open statement all refetch.
 */
const SUB_ACCOUNTS_CACHE_KEY = 'sub-account';

/** Short TTL: balances move on every receipt/payment. */
const SUB_ACCOUNTS_TTL_MS = 60 * 1000;

/**
 * Vouchers also move the cash of the treasury they post through — refresh the
 * treasury screens and the dashboard balance cards with the sub-accounts.
 */
const VOUCHER_INVALIDATE_KEYS = [
  SUB_ACCOUNTS_CACHE_KEY,
  'treasur',
  'financial-separation',
  'home-summary',
  'balance-check',
] as const;

/** Transfer edits/deletes move balances — also drop the dashboard balance cards. */
const TRANSFER_INVALIDATE_KEYS = [
  SUB_ACCOUNTS_CACHE_KEY,
  'financial-separation',
  'home-summary',
  'balance-check',
] as const;

@Injectable({ providedIn: 'root' })
export class SubAccountsService {
  private readonly api = inject(ApiService);

  // ─────────────── accounts ───────────────

  list(query: SubAccountsQuery = {}): Observable<PagedResponse<SubAccount>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.subAccounts.base, {
        params: this.toListParams(query),
        context: withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS }),
      })
      .pipe(toPaged<SubAccount>());
  }

  /** User-driven refresh — bypasses the in-memory cache. */
  refresh(query: SubAccountsQuery = {}): Observable<PagedResponse<SubAccount>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.subAccounts.base, {
        params: this.toListParams(query),
        context: withCacheBypass(withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS })),
      })
      .pipe(toPaged<SubAccount>());
  }

  getById(id: number): Observable<SubAccount> {
    return this.api.get<SubAccount>(API_ENDPOINTS.subAccounts.byId(id), {
      context: withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS }),
    });
  }

  create(payload: SubAccountPayload): Observable<SubAccount> {
    return this.api.post<SubAccount>(API_ENDPOINTS.subAccounts.base, payload, {
      context: withInlineHandling(
        withCacheInvalidate([SUB_ACCOUNTS_CACHE_KEY]),
      ),
    });
  }

  update(id: number, payload: SubAccountPayload): Observable<SubAccount> {
    return this.api.put<SubAccount>(
      API_ENDPOINTS.subAccounts.byId(id),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([SUB_ACCOUNTS_CACHE_KEY]),
        ),
      },
    );
  }

  delete(id: number): Observable<{ message: string }> {
    return this.api.delete<{ message: string }>(
      API_ENDPOINTS.subAccounts.byId(id),
      {
        context: withInlineHandling(
          withCacheInvalidate([SUB_ACCOUNTS_CACHE_KEY]),
        ),
      },
    );
  }

  // ─────────────── vouchers ───────────────

  /** Records a receipt/payment against one sub-account. */
  createVoucher(
    subAccountId: number,
    payload: CreateSubAccountVoucherPayload,
  ): Observable<SubAccountVoucher> {
    return this.api.post<SubAccountVoucher>(
      API_ENDPOINTS.subAccounts.vouchers(subAccountId),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate(VOUCHER_INVALIDATE_KEYS),
        ),
      },
    );
  }

  /** Updates an existing sub-account voucher. */
  updateVoucher(
    voucherId: number,
    payload: UpdateSubAccountVoucherPayload,
  ): Observable<SubAccountVoucher> {
    return this.api.put<SubAccountVoucher>(
      API_ENDPOINTS.subAccounts.voucherById(voucherId),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate(VOUCHER_INVALIDATE_KEYS),
        ),
      },
    );
  }

  /** Deletes a sub-account voucher and rolls back its effect on the balance. */
  deleteVoucher(voucherId: number): Observable<{ message: string }> {
    return this.api.delete<{ message: string }>(
      API_ENDPOINTS.subAccounts.voucherById(voucherId),
      {
        context: withInlineHandling(
          withCacheInvalidate(VOUCHER_INVALIDATE_KEYS),
        ),
      },
    );
  }

  listVouchers(
    query: SubAccountVouchersQuery = {},
  ): Observable<PagedResponse<SubAccountVoucher>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.subAccounts.allVouchers, {
        params: this.toVoucherParams(query),
        context: withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS }),
      })
      .pipe(toPaged<SubAccountVoucher>());
  }

  refreshVouchers(
    query: SubAccountVouchersQuery = {},
  ): Observable<PagedResponse<SubAccountVoucher>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.subAccounts.allVouchers, {
        params: this.toVoucherParams(query),
        context: withCacheBypass(withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS })),
      })
      .pipe(toPaged<SubAccountVoucher>());
  }

  // ─────────────── transfers ───────────────

  listTransfers(
    query: SubAccountTransfersQuery = {},
  ): Observable<PagedResponse<SubAccountTransfer>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.subAccounts.transfers, {
        params: this.toTransferParams(query),
        context: withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS }),
      })
      .pipe(toPaged<SubAccountTransfer>());
  }

  refreshTransfers(
    query: SubAccountTransfersQuery = {},
  ): Observable<PagedResponse<SubAccountTransfer>> {
    return this.api
      .get<unknown>(API_ENDPOINTS.subAccounts.transfers, {
        params: this.toTransferParams(query),
        context: withCacheBypass(withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS })),
      })
      .pipe(toPaged<SubAccountTransfer>());
  }

  /**
   * Records a money movement between two sub-accounts. Invalidates the
   * `sub-account` cache scope so both accounts' balances re-fetch everywhere.
   */
  createTransfer(
    payload: CreateSubAccountTransferPayload,
  ): Observable<SubAccountTransfer> {
    return this.api.post<SubAccountTransfer>(
      API_ENDPOINTS.subAccounts.transfers,
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate([SUB_ACCOUNTS_CACHE_KEY]),
        ),
      },
    );
  }

  /**
   * Edits a transfer — the server reverses the old legs and re-posts the new
   * ones. Representatives may only touch transfers between their own accounts
   * (enforced server-side).
   */
  updateTransfer(
    id: number,
    payload: UpdateSubAccountTransferPayload,
  ): Observable<ApiResult<SubAccountTransfer>> {
    return this.api.putWithMessage<SubAccountTransfer>(
      API_ENDPOINTS.subAccounts.transferById(id),
      payload,
      {
        context: withInlineHandling(
          withCacheInvalidate(TRANSFER_INVALIDATE_KEYS),
        ),
      },
    );
  }

  /** Deletes a transfer, moving the amount back from target to source. */
  deleteTransfer(id: number): Observable<ApiResult<unknown>> {
    return this.api.deleteWithMessage<unknown>(
      API_ENDPOINTS.subAccounts.transferById(id),
      {
        context: withInlineHandling(
          withCacheInvalidate(TRANSFER_INVALIDATE_KEYS),
        ),
      },
    );
  }

  private toTransferParams(
    query: SubAccountTransfersQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      fromSubAccountId: query.fromSubAccountId || undefined,
      toSubAccountId: query.toSubAccountId || undefined,
      from: query.from || undefined,
      to: query.to || undefined,
    };
  }

  // ─────────────── statement ───────────────

  statement(
    id: number,
    query: SubAccountStatementQuery = {},
  ): Observable<SubAccountStatement> {
    return this.api
      .get<unknown>(API_ENDPOINTS.subAccounts.statement(id), {
        params: this.toStatementParams(query),
        context: withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS }),
      })
      .pipe(map((res) => this.toStatement(res)));
  }

  refreshStatement(
    id: number,
    query: SubAccountStatementQuery = {},
  ): Observable<SubAccountStatement> {
    return this.api
      .get<unknown>(API_ENDPOINTS.subAccounts.statement(id), {
        params: this.toStatementParams(query),
        context: withCacheBypass(withCache({ ttlMs: SUB_ACCOUNTS_TTL_MS })),
      })
      .pipe(map((res) => this.toStatement(res)));
  }

  // ─────────────── param + shape mappers ───────────────

  private toListParams(query: SubAccountsQuery): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      search: query.search?.trim() || undefined,
      representativeId: query.representativeId || undefined,
      sort: query.sort && query.sort !== 'newest' ? query.sort : undefined,
    };
  }

  private toVoucherParams(
    query: SubAccountVouchersQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      search: query.search?.trim() || undefined,
      type: query.type || undefined,
      subAccountId: query.subAccountId || undefined,
    };
  }

  private toStatementParams(
    query: SubAccountStatementQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
    };
  }

  /** Normalizes the `{ account, vouchers }` envelope, hardening the inner page. */
  private toStatement(res: unknown): SubAccountStatement {
    const body = (res ?? {}) as Partial<SubAccountStatement>;
    return {
      account: (body.account ?? null) as SubAccount,
      vouchers: asPaged<SubAccountVoucher>(body.vouchers),
    };
  }
}
