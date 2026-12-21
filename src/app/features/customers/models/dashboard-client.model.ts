import { PagedResponse } from '../../../core/models/api-response.model';

/**
 * Backend status enum returned by `GET /dashboard/clients`.
 *
 *   New             — client has no contract yet
 *   OnTrack         — has contract(s); zero overdue installments
 *   OneOverdue      — exactly one installment overdue
 *   MultipleOverdue — two or more installments overdue
 */
export type DashboardClientStatus =
  | 'New'
  | 'OnTrack'
  | 'OneOverdue'
  | 'MultipleOverdue';

/**
 * Server-computed credit rating. `null` when `status === 'New'` (the client
 * has no contract on which to base a rating).
 *
 *   A — 0 overdue installments
 *   B — 1 overdue installment
 *   C — 2 or 3 overdue installments
 *   D — 4 or more overdue installments
 */
export type DashboardClientRating = 'A' | 'B' | 'C' | 'D';

/**
 * Wire shape of a single row in the clients list. Aggregate fields
 * (`goods`, `installmentProgress`, etc.) are `null` for clients without
 * a contract — keep them optional/nullable so the renderer can fall back
 * to a placeholder rather than crashing.
 */
export interface DashboardClient {
  id: number;
  fullName: string;
  phoneNumber: string;
  address: string;

  // ── contract aggregates across ALL of the client's contracts
  //    (null for `status === 'New'`) ──
  /** Every contract's goods, joined with "، " — not just one contract's. */
  goods: string | null;
  /** Display string in `paid/total` form aggregated across all contracts, e.g. "3/12". */
  installmentProgress: string | null;
  /** From the client's base (latest/active) contract — unaffected by the multi-contract aggregation above. */
  installmentAmount: number | null;
  /** Backend label, e.g. "Monthly". Translated at render time. From the base contract, same as `installmentAmount`. */
  paymentFrequency: string | null;
  /** Sum across ALL of the client's contracts. */
  totalContractAmount: number;
  /** Sum across ALL of the client's contracts. */
  remainingAmount: number;
  /** Total count of overdue installments across all of the client's contracts. */
  overdueInstallmentsCount: number;
  /** Sum of overdue installment amounts across all of the client's contracts. */
  overdueInstallmentsAmount: number;
  /** Due date of the oldest unpaid overdue installment; `null` when nothing is overdue. */
  oldestOverdueDueDate?: string | null;
  /** Days the oldest overdue installment is late as of today; `0` when nothing is overdue. */
  maxDelayDays?: number;

  rating: DashboardClientRating | null;
  status: DashboardClientStatus;
  /** App self-registrations arrive `false` and need an admin to activate them. */
  isActive: boolean;
  /** Full, ready-to-render photo URL. `null` when the client has no photo. */
  imageUrl: string | null;
}

/** Query params accepted by `GET /dashboard/clients`. */
export interface DashboardClientsQuery {
  pageIndex?: number;
  pageSize?: number;
  search?: string;
  /** When true, restrict the result set to overdue clients only. */
  onlyOverdue?: boolean;
  /** `false` → only clients awaiting activation. */
  isActive?: boolean;
  /**
   * The API hides clients whose contracts are all cash unless this is `true`.
   * The installment-clients screen keeps the default; pickers opt in.
   */
  includeCashOnly?: boolean;
}

/**
 * Wire shape of `data` after the standard `ApiResponse` envelope is
 * unwrapped — a paged client list plus the total count of overdue
 * clients (computed against the full dataset, not the current page).
 */
export interface DashboardClientsResponse {
  overdueClientsCount: number;
  clients: PagedResponse<DashboardClient>;
}

/**
 * POST /dashboard/clients body. The backend creates the linked AppUser.
 * Sent as `multipart/form-data` (see {@link CustomersService.createClient})
 * so the optional photo can ride along.
 */
export interface CreateClientPayload {
  fullName: string;
  email: string;
  nationalId: string;
  address: string;
  phoneNumber: string;
  whatsappNumber: string;
  password: string;
  /** Optional photo. Omitted from the request when `null`/absent. */
  image?: File | null;
}

/**
 * PUT /dashboard/clients/{id} body. Same shape as the create payload but
 * without `password` (credentials are not edited here). `nationalId` may be
 * an empty string — it is optional. Sent as `multipart/form-data`.
 */
export interface UpdateClientPayload {
  fullName: string;
  email: string;
  nationalId: string;
  address: string;
  phoneNumber: string;
  whatsappNumber: string;
  /**
   * Optional new photo. When omitted/`null` the server keeps the existing
   * photo; when present it replaces it.
   */
  image?: File | null;
}

/**
 * Full client record returned by POST /dashboard/clients.
 * `nationalId` is nullable since it is optional on creation.
 */
export interface CreatedClient {
  id: number;
  fullName: string;
  email: string;
  nationalId: string | null;
  address: string;
  phoneNumber: string;
  whatsappNumber: string;
  createdAt: string;
  /** Full, ready-to-render photo URL. `null` when the client has no photo. */
  imageUrl: string | null;
}

/**
 * Detailed client object from `GET /dashboard/clients/{id}`.
 * Includes extended fields not present in the paged list.
 */
export interface ClientProfileClient {
  id: number;
  fullName: string;
  email: string | null;
  nationalId: string | null;
  address: string;
  phoneNumber: string;
  whatsappNumber: string;
  createdAt: string;
  clientCode: string | null;
  region: string | null;
  occupation: string | null;
  building: string | null;
  floor: string | null;
  department: string | null;
  isActive: boolean;
  /** Full, ready-to-render photo URL. `null` when the client has no photo. */
  imageUrl: string | null;
}

/** Full response of `GET /dashboard/clients/{id}`. */
export interface ClientProfileResponse {
  client: ClientProfileClient;
  totalContractsCount: number;
  overdueContractsCount: number;
}

/** `PUT clients/{id}/toggle-active` → data. */
export interface ToggleClientActiveResult {
  id: number;
  isActive: boolean;
}

/** POST /dashboard/clients/{id}/password body. */
export interface ChangeClientPasswordPayload {
  newPassword: string;
}
