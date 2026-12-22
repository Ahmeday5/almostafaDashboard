/**
 * Single source of truth for backend endpoints.
 *
 * Paths are relative to `environment.apiUrl` (the ApiService prepends the
 * base and strips any leading slash so both forms work).
 */
export const API_ENDPOINTS = {
  auth: {
    login: 'dashboard/auth/login',
    logout: 'auth/logout',
    refresh: 'auth/refresh-token',
    me: 'dashboard/auth/me',
    /** Authoritative role + permission set for the logged-in user. */
    permissions: 'dashboard/auth/me/permissions',
  },
  appUsers: {
    base: 'dashboard/app-users',
    byId: (id: string) => `dashboard/app-users/${encodeURIComponent(id)}`,
    roles: 'dashboard/app-users/roles',
    /** POST (no body) — short-lived session as that user; no refresh token. */
    impersonate: (id: string) => `dashboard/app-users/${encodeURIComponent(id)}/impersonate`,
  },
  treasuries: {
    base: 'dashboard/treasuries',
    byId: (id: number) => `dashboard/treasuries/${id}`,
    transfers: 'dashboard/treasuries/transfers',
    /** PUT edit / DELETE (reverses the balances) a single inter-treasury transfer. */
    transferById: (id: number) => `dashboard/treasuries/transfers/${id}`,
    operations: 'dashboard/treasuries/operations',
    /** PUT edit / DELETE (reverses the balance effect) a single manual operation. */
    operationById: (id: number) => `dashboard/treasuries/operations/${id}`,
    monthlyProfits: 'dashboard/treasuries/monthly-profits',
    /** Lightweight `{id,name}` list for pickers (role-scoped server-side). */
    lookup: 'dashboard/treasuries/lookup',
  },
  subAccounts: {
    base: 'dashboard/sub-accounts',
    byId: (id: number) => `dashboard/sub-accounts/${id}`,
    /** POST: add a receipt/payment voucher to a given sub-account. */
    vouchers: (id: number) => `dashboard/sub-accounts/${id}/vouchers`,
    /** GET (paged): every voucher across all sub-accounts — search + type + subAccount filters. */
    allVouchers: 'dashboard/sub-accounts/vouchers',
    /** PUT: update an existing sub-account voucher by its own id. */
    voucherById: (voucherId: number) => `dashboard/sub-accounts/vouchers/${voucherId}`,
    /** GET (paged): a single sub-account's full ledger (account header + vouchers page). */
    statement: (id: number) => `dashboard/sub-accounts/${id}/statement`,
    /** GET (paged) / POST: money movements between two sub-accounts. */
    transfers: 'dashboard/sub-accounts/transfers',
    /** PUT edit / DELETE (reverses the balances) a single sub-account transfer. */
    transferById: (id: number) => `dashboard/sub-accounts/transfers/${id}`,
  },
  shareholders: {
    base: 'dashboard/shareholders',
    byId: (id: number) => `dashboard/shareholders/${id}`,
    /** POST: execute a profit distribution across all shareholders. */
    profitSettlement: 'dashboard/shareholders/profit-settlement',
    /** GET: preview the pending distribution + the profits treasury to draw from. */
    profitSettlementPreview: 'dashboard/shareholders/profit-settlement/preview',
    /** POST (idempotent): zero sub-1.00 rounding residue left in the profits treasury. */
    profitSettlementFixRounding: 'dashboard/shareholders/profit-settlement/fix-rounding',
    /** GET (paged): history of executed profit settlements. */
    profitSettlements: 'dashboard/shareholders/profit-settlements',
    profitSettlementById: (id: number) =>
      `dashboard/shareholders/profit-settlements/${id}`,
    /** POST: roll part of one shareholder's accrued profit into their capital. */
    capitalizeProfit: (id: number) =>
      `dashboard/shareholders/${id}/capitalize-profit`,
    /** POST a deposit/withdrawal · GET (paged) the capital-movement ledger. */
    capitalTransactions: (id: number) =>
      `dashboard/shareholders/${id}/capital-transactions`,
    /** PUT edit / DELETE a single capital deposit or withdrawal (not profit rows). */
    capitalTransactionById: (shareholderId: number, txId: number) =>
      `dashboard/shareholders/${shareholderId}/capital-transactions/${txId}`,
    /** POST: roll every shareholder's accrued profit into their capital in one shot. */
    capitalizeAllProfits: 'dashboard/shareholders/capitalize-all-profits',
    /** GET (paged): full ledger for one shareholder — capital + profit movements. */
    statement: (id: number) => `dashboard/shareholders/${id}/statement`,
    /** GET (paged): company profit treasury ledger — all received/paid entries. */
    companyProfitStatement: 'dashboard/company-profit-statement',
    /** GET: every treasury (incl. profit/representative ones) for the shareholder-area treasury pickers. */
    treasuriesLookup: 'dashboard/shareholders/treasuries-lookup',
    /** GET: shareholders count + total capital + company balance. */
    summary: 'dashboard/shareholders/summary',
    /** GET (paged) / POST capital classifications (تصنيفات رأس المال). */
    capitalClassifications: 'dashboard/shareholders/capital-classifications',
    capitalClassificationById: (id: number) =>
      `dashboard/shareholders/capital-classifications/${id}`,
    /** GET: company-wide ledger of every capital movement tagged with this classification. */
    capitalClassificationStatement: (id: number) =>
      `dashboard/shareholders/capital-classifications/${id}/statement`,
    /** POST: direct deposit/withdrawal on the company balance. */
    companyBalanceTransactions: 'dashboard/shareholders/company-balance/transactions',
    /** PUT edit / DELETE one editable company-balance line — `?source=Voucher|Transfer`. */
    companyBalanceTransactionById: (id: number) =>
      `dashboard/shareholders/company-balance/transactions/${id}`,
    /** POST (Admin, one-time): move legacy company cash back to the operating treasuries. */
    companyBalanceReconcile: 'dashboard/shareholders/company-balance/reconcile-historical',
    /** POST (admin, idempotent): merge legacy company profit-share rows into vouchers. */
    companyBalanceConsolidate: 'dashboard/shareholders/company-balance/consolidate-historical',
  },
  warehouses: {
    base: 'dashboard/warehouses',
    byId: (id: number) => `dashboard/warehouses/${id}`,
    summary: 'dashboard/warehouses/summary',
    inventory: 'dashboard/warehouses/inventory',
    /** GET: per-warehouse + grand totals, same filters as `inventory`. */
    inventoryTotals: 'dashboard/warehouses/inventory/totals',
    /** Lightweight `{id,name}` list for pickers (role-scoped server-side). */
    lookup: 'dashboard/warehouses/lookup',
  },
  products: {
    base: 'dashboard/products',
    byId: (id: number) => `dashboard/products/${id}`,
    /** Lightweight `{id,name}` list for pickers. */
    lookup: 'dashboard/products/lookup',
  },
  categories: {
    base: 'dashboard/categories',
    byId: (id: number) => `dashboard/categories/${id}`,
  },
  suppliers: {
    base: 'dashboard/suppliers',
    byId: (id: number) => `dashboard/suppliers/${id}`,
    statement: (id: number) => `dashboard/suppliers/${id}/statement`,
    /** Lightweight `{id,name}` list for the supplier picker — every supplier, for every role. */
    lookup: 'dashboard/suppliers/lookup',
    /** POST: record a direct payment (not tied to an invoice) for a supplier. */
    payments: (id: number) => `dashboard/suppliers/${id}/payments`,
    /** PUT edit / DELETE one direct payment (gated per row by `canEdit` / `canDelete`). */
    paymentById: (id: number, paymentId: number) =>
      `dashboard/suppliers/${id}/payments/${paymentId}`,
  },
  purchaseInvoices: {
    base: 'dashboard/supplier-purchase-invoices',
    byId: (id: number) => `dashboard/supplier-purchase-invoices/${id}`,
    summary: 'dashboard/supplier-purchase-invoices/summary',
    confirm: (id: number) =>
      `dashboard/supplier-purchase-invoices/${id}/confirm`,
    /** POST: record a (partial or full) payment against a non-Draft invoice. */
    payments: (id: number) =>
      `dashboard/supplier-purchase-invoices/${id}/payments`,
    /**
     * POST: create a "direct" invoice — no warehouse, free-text `productName`
     * line items, no draft/confirm step (always final).
     */
    direct: 'dashboard/supplier-purchase-invoices/direct',
    /**
     * PUT: edit a direct invoice. The server rejects this with 400 when the
     * target invoice is actually warehouse-linked (`isDirect: false`) —
     * callers must branch on the invoice's own `isDirect` flag, not guess.
     */
    directById: (id: number) =>
      `dashboard/supplier-purchase-invoices/${id}/direct`,
  },
  dashboard: {
    summary: 'dashboard/summary',
    homeSummary: 'dashboard/home-summary',
    /** GET: trial balance — assets vs obligations reconciliation (Admin only). */
    balanceCheck: 'dashboard/balance-check',
    vouchers: 'dashboard/vouchers',
    voucherById: (id: number) => `dashboard/vouchers/${id}`,
    /** GET: unified counterparty search for the voucher form (`search`, optional `type`). */
    voucherParties: 'dashboard/vouchers/parties',
  },
  expenses: {
    /** GET (paged, wrapped in `{summary, items}`) / POST. */
    base: 'dashboard/expenses',
    /** PUT / DELETE a single expense. */
    byId: (id: number) => `dashboard/expenses/${id}`,
  },
  revenues: {
    /** GET (paged, wrapped in `{summary, items}`) / POST. */
    base: 'dashboard/revenues',
    /** PUT / DELETE a single revenue. */
    byId: (id: number) => `dashboard/revenues/${id}`,
  },
  charts: {
    profitsLast6Months: 'dashboard/charts/profits-last-6-months',
  },
  installments: {
    dueThisWeek: 'dashboard/installments/due-this-week',
    /**
     * Records a payment against an open installment contract.
     * Note: this endpoint is mounted at the API root (no /dashboard prefix).
     */
    pay: 'installments/pay',
    /**
     * PUT edit / DELETE a single installment payment voucher. The backend
     * re-applies every remaining payment to the installments oldest-first,
     * so callers must refetch the contract details afterwards.
     */
    paymentById: (voucherId: number) =>
      `dashboard/installments/payments/${voucherId}`,
  },
  clientOrders: {
    base: 'dashboard/client-orders',
    reject: (id: number) => `dashboard/client-orders/${id}/reject`,
    convertToContract: (id: number) =>
      `dashboard/client-orders/${id}/convert-to-contract`,
  },
  clients: {
    base: 'dashboard/clients',
    byId: (id: number) => `dashboard/clients/${id}`,
    /** DELETE: removes a client (fails if it has linked contracts/orders). */
    delete: (id: number) => `dashboard/clients/${id}`,
    topThisMonth: 'dashboard/clients/top-this-month',
    contracts: (id: number) => `dashboard/clients/${id}/contracts`,
    /** POST: sets a new password for the client's linked AppUser account. */
    password: (id: number) => `dashboard/clients/${id}/password`,
    /** PUT: flips the client's `isActive` flag → `{ id, isActive }`. */
    toggleActive: (id: number) => `dashboard/clients/${id}/toggle-active`,
  },
  inventory: {
    alerts: 'dashboard/inventory/alerts',
  },
  financial: {
    separation: 'dashboard/financial-separation',
  },
  representatives: {
    base: 'dashboard/representatives',
    byId: (id: number) => `dashboard/representatives/${id}`,
    /** Per-representative sub-treasury balances + accumulated commission. */
    subTreasuries: 'dashboard/representatives/sub-treasuries',
    /** Lightweight `{id,name}` list for pickers (role-scoped server-side). */
    lookup: 'dashboard/representatives/lookup',
    /** Admin: full account statement for a given representative. */
    statement: (id: number) => `dashboard/representatives/${id}/statement`,
    /** Representative: own account statement (forbidden for admins). */
    myStatement: 'dashboard/representatives/me/statement',
    /** Admin: pay (part of) a representative's outstanding commission. */
    commissionPayout: (id: number) =>
      `dashboard/representatives/${id}/commission-payout`,
    /** Admin: paginated history of commission payouts. */
    commissionPayouts: 'dashboard/representatives/commission-payouts',
    /** Admin: edit/delete a single commission payout voucher. */
    commissionPayoutById: (id: number) =>
      `dashboard/representatives/commission-payouts/${id}`,
  },
  contracts: {
    base: 'dashboard/contracts',
    byId: (id: number) => `dashboard/contracts/${id}`,
    /** DELETE: permanently removes a contract — only allowed when Cancelled. */
    delete: (id: number) => `dashboard/contracts/${id}`,
    details: (id: number) => `dashboard/contracts/${id}/details`,
    cancel: (id: number) => `dashboard/contracts/${id}/cancel`,
    returnContract: (id: number) => `dashboard/contracts/${id}/return`,
    /** POST: create a direct contract (free-text items) + its optional supplier invoice, atomically. */
    direct: 'dashboard/contracts/direct',
    /** PUT: edit a direct contract + update its linked supplier invoice in place. */
    updateDirect: (id: number) => `dashboard/contracts/direct/${id}`,
  },
} as const;
