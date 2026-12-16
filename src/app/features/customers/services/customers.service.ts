import { Injectable, inject } from '@angular/core';
import { Observable, of } from 'rxjs';
import { delay, map } from 'rxjs/operators';
import { asPaged, fetchAllPages } from '../../../core/utils/api-list.util';
import {
  ChangeClientPasswordPayload,
  ClientProfileResponse,
  CreateClientPayload,
  CreatedClient,
  DashboardClient,
  DashboardClientsQuery,
  DashboardClientsResponse,
  ToggleClientActiveResult,
  UpdateClientPayload,
} from '../models/dashboard-client.model';
import {
  ClientContractRow,
  ClientContractsQuery,
  ClientContractsResponse,
} from '../models/client-statement.model';
import { ApiService } from '../../../core/services/api.service';
import { API_ENDPOINTS } from '../../../core/constants/api-endpoints.const';
import { ApiResult } from '../../../core/models/api-response.model';
import {
  withCache,
  withCacheBypass,
  withCacheInvalidate,
  withInlineHandling,
  withSilentErrors,
} from '../../../core/http/http-context.tokens';

const CLIENTS_TTL_MS = 2 * 60 * 1000; // 2 min — list churns whenever a payment is recorded
/**
 * Invalidating `'clients'` (not `'client'`) clears the clients-list cache
 * without also nuking unrelated `client-orders` entries, while still
 * matching the looser `onInvalidate('client')` listeners (substring).
 */
const CLIENTS_CACHE_KEY = 'clients';

// Local pagination shape used by the mock — keep until this feature is wired
// to the real backend, then migrate to `PaginatedResponse<T>` from api-response.model.
export type QueryParams = Record<
  string,
  string | number | boolean | null | undefined
>;
export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

@Injectable({ providedIn: 'root' })
export class CustomersService {
  private readonly api = inject(ApiService);

  listDashboard(
    query: DashboardClientsQuery = {},
  ): Observable<DashboardClientsResponse> {
    return this.api.get<DashboardClientsResponse>(API_ENDPOINTS.clients.base, {
      params: this.toClientsParams(query),
      context: withCache({ ttlMs: CLIENTS_TTL_MS }),
    });
  }

  /** User-driven refresh — bypasses the in-memory cache. */
  refreshDashboard(
    query: DashboardClientsQuery = {},
  ): Observable<DashboardClientsResponse> {
    return this.api.get<DashboardClientsResponse>(API_ENDPOINTS.clients.base, {
      params: this.toClientsParams(query),
      context: withCacheBypass(withCache({ ttlMs: CLIENTS_TTL_MS })),
    });
  }

  /**
   * Flat client list (id + name + phone) for entity pickers — e.g. the
   * contract/payment client select and the voucher "related party" select.
   *
   * Walks every page (see `fetchAllPages`) instead of betting on a single
   * oversized page, so the picker never silently drops clients once the
   * roster grows past a hard-coded size.
   */
  listAllClients(): Observable<DashboardClient[]> {
    return fetchAllPages<DashboardClient>((pageIndex, pageSize) =>
      // Pickers need every client — including those whose contracts are all
      // cash, which `GET /clients` hides by default.
      this.listDashboard({ pageIndex, pageSize, includeCashOnly: true }).pipe(
        map((res) => asPaged<DashboardClient>(res?.clients)),
      ),
    );
  }

  /**
   * Creates a client (and the linked AppUser, server-side). Invalidates the
   * clients cache scope so the list — and the overdue badge — re-fetch.
   */
  createClient(payload: CreateClientPayload): Observable<CreatedClient> {
    return this.api.post<CreatedClient>(
      API_ENDPOINTS.clients.base,
      this.buildCreateForm(payload),
      {
        context: withInlineHandling(
          withCacheInvalidate([CLIENTS_CACHE_KEY]),
        ),
      },
    );
  }

  /**
   * Builds the `multipart/form-data` body for client creation. The browser
   * sets `Content-Type` (with the boundary) automatically for a `FormData`
   * body — we must not set it ourselves. The optional photo is appended
   * only when present, so a client without a photo sends no `Image` field.
   */
  private buildCreateForm(payload: CreateClientPayload): FormData {
    const fd = new FormData();
    fd.append('FullName', payload.fullName.trim());
    fd.append('Email', payload.email.trim());
    fd.append('NationalId', payload.nationalId.trim());
    fd.append('Address', payload.address.trim());
    fd.append('PhoneNumber', payload.phoneNumber.trim());
    fd.append('WhatsappNumber', payload.whatsappNumber.trim());
    fd.append('Password', payload.password);
    if (payload.image) fd.append('Image', payload.image);
    return fd;
  }

  /**
   * Full client profile — `GET /dashboard/clients/{id}`.
   * Returns the extended client object plus contract summary counters.
   */
  getClientProfile(id: number): Observable<ClientProfileResponse> {
    return this.api.get<ClientProfileResponse>(API_ENDPOINTS.clients.byId(id), {
      context: withCacheBypass(withCache({ ttlMs: CLIENTS_TTL_MS })),
    });
  }

  /**
   * Fetches a single client's record used to pre-fill the edit form.
   * Maps from the full profile response to the `CreatedClient` shape.
   */
  getClient(id: number): Observable<CreatedClient> {
    return this.getClientProfile(id).pipe(
      map((res) => res.client as unknown as CreatedClient),
    );
  }

  /**
   * Updates a client (PUT /dashboard/clients/{id}). Invalidates the clients
   * cache scope so the list — and the overdue badge — re-fetch.
   */
  updateClient(
    id: number,
    payload: UpdateClientPayload,
  ): Observable<CreatedClient> {
    return this.api.put<CreatedClient>(
      API_ENDPOINTS.clients.byId(id),
      this.buildUpdateForm(payload),
      {
        context: withInlineHandling(withCacheInvalidate([CLIENTS_CACHE_KEY])),
      },
    );
  }

  /**
   * Builds the `multipart/form-data` body for a client update. A new photo is
   * appended only when the user picked one; leaving `Image` out tells the
   * server to keep the existing photo.
   */
  private buildUpdateForm(payload: UpdateClientPayload): FormData {
    const fd = new FormData();
    fd.append('FullName', payload.fullName.trim());
    fd.append('Email', payload.email.trim());
    fd.append('NationalId', payload.nationalId.trim());
    fd.append('Address', payload.address.trim());
    fd.append('PhoneNumber', payload.phoneNumber.trim());
    fd.append('WhatsappNumber', payload.whatsappNumber.trim());
    if (payload.image) fd.append('Image', payload.image);
    return fd;
  }

  /**
   * Sets a new password for the client's linked AppUser account
   * (POST /dashboard/clients/{id}/password). Does not touch the clients
   * list cache — the password isn't rendered anywhere in it.
   */
  changeClientPassword(
    id: number,
    payload: ChangeClientPasswordPayload,
  ): Observable<void> {
    return this.api.put<void>(
      API_ENDPOINTS.clients.password(id),
      payload,
      { context: withInlineHandling() },
    );
  }

  /**
   * Deletes a client (DELETE /dashboard/clients/{id}). Fails server-side
   * (400) if the client still has linked contracts or orders — the caller
   * surfaces that message as-is. Invalidates the clients cache scope.
   */
  deleteClient(id: number): Observable<void> {
    return this.api.delete<void>(API_ENDPOINTS.clients.delete(id), {
      context: withInlineHandling(withCacheInvalidate([CLIENTS_CACHE_KEY])),
    });
  }

  /** Activates / deactivates a client — keeps the server message for the toast. */
  toggleActive(id: number): Observable<ApiResult<ToggleClientActiveResult>> {
    return this.api.putWithMessage<ToggleClientActiveResult>(
      API_ENDPOINTS.clients.toggleActive(id),
      {},
      { context: withInlineHandling(withCacheInvalidate([CLIENTS_CACHE_KEY])) },
    );
  }

  private toClientsParams(
    query: DashboardClientsQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      search: query.search?.trim() || undefined,
      onlyOverdue: query.onlyOverdue ? true : undefined,
      isActive: query.isActive ?? undefined,
      includeCashOnly: query.includeCashOnly ? true : undefined,
    };
  }

  // ── Client contracts (real API) ─────────────────────────────────────────

  getClientContracts(
    clientId: number,
    query: ClientContractsQuery = {},
  ): Observable<ClientContractsResponse> {
    return this.api
      .get<ClientContractsResponse>(API_ENDPOINTS.clients.contracts(clientId), {
        params: this.toClientContractsParams(query),
        // Caller shows its own contextual toast on failure — skip the global one.
        context: withSilentErrors(withCache({ ttlMs: CLIENTS_TTL_MS })),
      })
      .pipe(map((res) => this.normalizeClientContracts(res)));
  }

  refreshClientContracts(
    clientId: number,
    query: ClientContractsQuery = {},
  ): Observable<ClientContractsResponse> {
    return this.api
      .get<ClientContractsResponse>(API_ENDPOINTS.clients.contracts(clientId), {
        params: this.toClientContractsParams(query),
        context: withSilentErrors(withCacheBypass(withCache({ ttlMs: CLIENTS_TTL_MS }))),
      })
      .pipe(map((res) => this.normalizeClientContracts(res)));
  }

  private toClientContractsParams(
    query: ClientContractsQuery,
  ): Record<string, unknown> {
    return {
      PageIndex: query.pageIndex ?? 1,
      PageSize: query.pageSize ?? 10,
      representativeId: query.representativeId ?? undefined,
    };
  }

  private normalizeClientContracts(
    res: ClientContractsResponse | null | undefined,
  ): ClientContractsResponse {
    return {
      summary: {
        totalContractsValue: res?.summary?.totalContractsValue ?? 0,
        totalRemaining: res?.summary?.totalRemaining ?? 0,
        totalOverdue: res?.summary?.totalOverdue ?? 0,
      },
      items: asPaged<ClientContractRow>(res?.items),
    };
  }

  recordPayment(_data: {
    contractId: string;
    amount: number;
    method: string;
    date: string;
  }): Observable<void> {
    return of(undefined).pipe(delay(400));
  }
}
