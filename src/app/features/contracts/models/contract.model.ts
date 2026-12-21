import { PaymentType } from '../constants/payment-type.const';

/**
 * Backend `PaymentFrequency` enum (Monthly = 1, Bimonthly, Quarterly = 3, SemiAnnual = 4).
 * Sent/received by name. Daily/Weekly/Yearly are no longer supported.
 */
export type ContractPaymentFrequency = 'Monthly' | 'Bimonthly' | 'Quarterly' | 'SemiAnnual';

export type ContractStatus =
  | 'Active'
  | 'Completed'
  | 'Defaulted'
  | 'Cancelled';

/** Single item line in a regular (inventory-linked) contract. */
export interface ContractItem {
  productId: number;
  warehouseId: number;
  quantity: number;
}

/** Single item line in a direct (free-text) contract. */
export interface DirectContractItem {
  productName: string;
  purchasePrice: number;
  quantity: number;
}

// ─────────────────────────────────────────────────────────────────
//  Shared terms — identical across create / direct / update.
// ─────────────────────────────────────────────────────────────────

/**
 * Commercial terms of a contract as held by the forms.
 *
 * A **cash** contract (`paymentType = Cash`) carries `cashPrice`, the receiving
 * `treasuryId`, and `downPayment` (= المدفوع الآن). The باقي (`cashPrice −
 * downPayment`) is collected later as a single installment; `downPayment = 0`
 * or `= cashPrice` both mean paid-in-full. `firstInstallmentDate` is the
 * optional تاريخ تحصيل الباقي. An **installment** contract carries the full
 * schedule.
 */
export interface ContractTermsForm {
  paymentType: PaymentType;
  dateOfSale: string;
  cashPrice: number;
  treasuryId: number;
  downPayment: number;
  /** 0..100. */
  profitRate: number;
  installmentsCount: number;
  installmentAmount: number;
  paymentFrequency: ContractPaymentFrequency;
  firstInstallmentDate: string;
  isCustomInstallmentAmount?: boolean;
  representativeId: number | null;
  /**
   * Admin override of the representative's commission, 0..100. `null` = use
   * the representative's default rate. Ignored by the server for a rep caller.
   */
  representativeCommissionPercent?: number | null;
  notes?: string;
}

/**
 * Wire shape of the terms. Installment-only fields are omitted for a cash
 * contract; `representativeId` / `representativeCommissionPercent` are
 * omitted when unset (sending `0`/`null` makes the backend look up rep #0).
 */
export interface ContractTermsPayload {
  paymentType: PaymentType;
  dateOfSale: string;
  cashPrice: number;
  treasuryId: number;
  downPayment?: number;
  profitRate?: number;
  installmentsCount?: number;
  installmentAmount?: number;
  paymentFrequency?: ContractPaymentFrequency;
  firstInstallmentDate?: string;
  isCustomInstallmentAmount?: boolean;
  representativeId?: number;
  representativeCommissionPercent?: number;
  notes?: string;
}

export function buildContractTerms(form: ContractTermsForm): ContractTermsPayload {
  const payload: ContractTermsPayload = {
    paymentType: form.paymentType,
    dateOfSale: form.dateOfSale,
    cashPrice: form.cashPrice,
    treasuryId: form.treasuryId,
  };

  if (form.paymentType === PaymentType.Installment) {
    payload.downPayment = form.downPayment;
    payload.profitRate = form.profitRate;
    payload.installmentsCount = form.installmentsCount;
    payload.installmentAmount = form.installmentAmount;
    payload.paymentFrequency = form.paymentFrequency;
    payload.firstInstallmentDate = form.firstInstallmentDate;
    if (form.isCustomInstallmentAmount) payload.isCustomInstallmentAmount = true;
  } else {
    // Cash — paid in two parts. `downPayment` = المدفوع الآن (0 or = cashPrice
    // both mean paid in full). When a باقي remains, send تاريخ تحصيل الباقي so
    // the server dates the single remaining installment (it falls back to
    // `dateOfSale` when omitted).
    payload.downPayment = form.downPayment;
    if (form.firstInstallmentDate) payload.firstInstallmentDate = form.firstInstallmentDate;
  }

  if (form.representativeId && form.representativeId > 0) {
    payload.representativeId = form.representativeId;
    const pct = form.representativeCommissionPercent;
    if (pct !== null && pct !== undefined && Number.isFinite(pct)) {
      payload.representativeCommissionPercent = pct;
    }
  }

  const trimmedNotes = form.notes?.trim();
  if (trimmedNotes) payload.notes = trimmedNotes;

  return payload;
}

// ─────────────────────────────────────────────────────────────────
//  POST /dashboard/contracts · PUT /dashboard/contracts/{id}
// ─────────────────────────────────────────────────────────────────

export interface ContractFormState extends ContractTermsForm {
  clientId: number;
  items: ContractItem[];
}

/** The edit page submits the same state (`purchasePrice` is never sent). */
export type UpdateContractFormState = ContractFormState;

export interface CreateContractPayload extends ContractTermsPayload {
  clientId: number;
  items: ContractItem[];
}

export type UpdateContractPayload = CreateContractPayload;

export function buildCreateContractPayload(form: ContractFormState): CreateContractPayload {
  return { clientId: form.clientId, items: form.items, ...buildContractTerms(form) };
}

export const buildUpdateContractPayload = buildCreateContractPayload;

/** Response shape of `POST` / `PUT /dashboard/contracts`. */
export interface CreatedContract {
  id: number;
  clientId: number;
  paymentType: PaymentType | string;
  dateOfSale: string;
  cashPrice: number;
  downPayment: number;
  profitRate: number;
  installmentsCount: number;
  installmentAmount: number;
  paymentFrequency: ContractPaymentFrequency;
  firstInstallmentDate: string;
  status: ContractStatus;
  /** May be `null` when no rep was attached. */
  representativeId: number | null;
  representativeCommission: number;
  representativeCommissionPercent: number | null;
  notes: string | null;
}

// ─────────────────────────────────────────────────────────────────
//  POST /dashboard/contracts/direct — free-text items, no warehouse.
// ─────────────────────────────────────────────────────────────────

/** One line of the supplier invoice embedded in a direct contract. */
export interface DirectContractInvoiceLine {
  productName: string;
  quantity: number;
  unitPrice: number;
  /** Flat amount for the whole line, between 0 and quantity × unitPrice. */
  discountAmount: number;
}

/**
 * Supplier purchase invoice embedded in a direct contract
 * (`supplierInvoice` on `POST /contracts/direct` and `PUT /contracts/direct/{id}`).
 *
 * The backend saves the contract and its invoice in one transaction: both are
 * saved or neither is. On edit it updates the SAME linked invoice in place,
 * and omitting the object leaves any linked invoice untouched.
 */
export interface DirectContractSupplierInvoice {
  supplierId: number;
  /** `yyyy-MM-dd` or ISO. Omitted → the server uses the contract's `dateOfSale`. */
  invoiceDate?: string;
  /** `>= 0` and `<=` the invoice net total. */
  paidAmount: number;
  /** Required whenever `paidAmount > 0`. */
  treasuryId: number | null;
  notes: string | null;
  /** Omitted/empty → the server builds the lines from the contract `items`. */
  items?: DirectContractInvoiceLine[];
}

/**
 * The invoice as edited in the direct-contract wizard before submit — always
 * carries its own date (`yyyy-MM-dd`) and lines, which also drive the
 * contract's item rows so both stay identical.
 */
export interface SupplierInvoiceDraft extends DirectContractSupplierInvoice {
  invoiceDate: string;
  items: DirectContractInvoiceLine[];
}

/** The invoice linked to a direct contract, as returned by create/edit/details. */
export interface LinkedSupplierInvoice {
  id: number;
  invoiceNumber: string;
  supplierId: number;
  paidAmount: number;
  treasuryId: number | null;
  totalAmount: number;
}

export interface DirectContractFormState extends ContractTermsForm {
  clientId: number;
  items: DirectContractItem[];
  supplierId?: number | null;
  /** Omitted → no invoice is created (create) / the linked one is kept (edit). */
  supplierInvoice?: DirectContractSupplierInvoice | null;
}

export interface CreateDirectContractPayload extends ContractTermsPayload {
  clientId: number;
  items: DirectContractItem[];
  /** Omitted when no supplier is attached. Must equal `supplierInvoice.supplierId`. */
  supplierId?: number;
  supplierInvoice?: DirectContractSupplierInvoice;
}

export function buildDirectContractPayload(form: DirectContractFormState): CreateDirectContractPayload {
  const payload: CreateDirectContractPayload = {
    clientId: form.clientId,
    items: form.items.map((item) => ({
      productName: item.productName.trim(),
      purchasePrice: item.purchasePrice,
      quantity: item.quantity,
    })),
    ...buildContractTerms(form),
  };

  const invoice = form.supplierInvoice;
  // The backend rejects a contract supplier that differs from the invoice's,
  // so the invoice is the single source of truth whenever it is sent.
  const supplierId = invoice?.supplierId ?? form.supplierId;
  if (supplierId && supplierId > 0) payload.supplierId = supplierId;
  if (invoice) payload.supplierInvoice = buildSupplierInvoice(invoice);
  return payload;
}

function buildSupplierInvoice(invoice: DirectContractSupplierInvoice): DirectContractSupplierInvoice {
  const result: DirectContractSupplierInvoice = {
    supplierId: invoice.supplierId,
    paidAmount: invoice.paidAmount,
    treasuryId: invoice.paidAmount > 0 ? invoice.treasuryId : null,
    notes: invoice.notes?.trim() || null,
  };
  if (invoice.invoiceDate) result.invoiceDate = invoice.invoiceDate;
  if (invoice.items?.length) {
    result.items = invoice.items.map((line) => ({
      productName: line.productName.trim(),
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountAmount: line.discountAmount,
    }));
  }
  return result;
}

/** Net total of an embedded invoice: Σ(quantity × unitPrice − discountAmount). */
export function supplierInvoiceNetTotal(lines: readonly DirectContractInvoiceLine[]): number {
  const total = lines.reduce(
    (sum, l) => sum + Math.max(0, l.quantity * l.unitPrice - l.discountAmount),
    0,
  );
  return Math.round(total * 100) / 100;
}

export interface CreatedDirectContract extends CreatedContract {
  supplierId: number | null;
  supplierInvoice?: LinkedSupplierInvoice | null;
}

// ─────────────────────────────────────────────────────────────────
//  GET /dashboard/contracts — the sales (contracts) register.
// ─────────────────────────────────────────────────────────────────

export interface ContractListItemLine {
  productId: number | null;
  productName: string | null;
  quantity: number;
}

export interface ContractListItem {
  id: number;
  clientId: number;
  clientName: string;
  clientPhone: string | null;
  paymentType: PaymentType | string;
  isDirectContract: boolean;
  items: ContractListItemLine[] | null;
  dateOfSale: string;
  /** `null` / `0` = الإدارة. */
  representativeId: number | null;
  representativeName: string | null;
  cashPrice: number;
  downPayment: number;
  installmentsCount: number;
  installmentAmount: number;
  status: ContractStatus | string;
  notes: string | null;
  createdAt: string;
  totalContractAmount: number;
  totalPaid: number;
  remainingAmount: number;
}

export interface ContractsQuery {
  pageIndex?: number;
  pageSize?: number;
  paymentType?: PaymentType | null;
  isDirect?: boolean | null;
  status?: ContractStatus | '' | null;
  clientId?: number | null;
  /** `0` = الإدارة (no representative). */
  representativeId?: number | null;
  fromDate?: string;
  toDate?: string;
  search?: string;
}
