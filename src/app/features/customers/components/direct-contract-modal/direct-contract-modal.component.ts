import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';

import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { ContractPrintModalComponent } from '../../../contracts/components/contract-print-modal/contract-print-modal.component';
import { SupplierInvoiceDraftModalComponent } from '../supplier-invoice-draft-modal/supplier-invoice-draft-modal.component';
import { FormErrorComponent } from '../../../../shared/components/form-error/form-error.component';
import {
  SearchableSelectComponent,
  SearchableSelectOption,
} from '../../../../shared/components/searchable-select/searchable-select.component';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';
import { ToastService } from '../../../../core/services/toast.service';
import { AuthService } from '../../../../core/services/auth.service';
import { LookupItem } from '../../../../core/models/lookup.model';

import { ContractsService } from '../../../contracts/services/contracts.service';
import { CustomersService } from '../../services/customers.service';
import { TreasuryService } from '../../../treasury/services/treasury.service';
import { RepsService } from '../../../reps/services/reps.service';
import { SuppliersService } from '../../../suppliers/services/suppliers.service';
import { TreasuryLookupItem } from '../../../treasury/models/treasury-lookup.model';
import { toTreasuryOption } from '../../../treasury/utils/treasury-lookup.util';

import {
  ContractPaymentFrequency,
  CreatedDirectContract,
  DirectContractFormState,
  DirectContractItem,
  LinkedSupplierInvoice,
  SupplierInvoiceDraft,
  supplierInvoiceNetTotal,
} from '../../../contracts/models/contract.model';
import {
  PaymentType,
  paymentTypeLabel,
  toPaymentType,
} from '../../../contracts/constants/payment-type.const';
import { ContractTypeSelectorComponent } from '../../../contracts/components/contract-type-selector/contract-type-selector.component';
import {
  COMMISSION_PERCENT_VALIDATORS,
  INSTALLMENT_ONLY_CONTROLS,
  applyPaymentTypeToForm,
  dateInputToIso,
  readCommissionPercent,
  repDefaultCommission,
} from '../../../contracts/utils/contract-terms.util';
import { DashboardClient } from '../../models/dashboard-client.model';

type WizardStepKey = 'client' | 'items' | 'payment' | 'review';

interface WizardStep {
  readonly key: WizardStepKey;
  readonly label: string;
  /** Controls validated before leaving the step. */
  readonly controls: readonly string[];
}

const WIZARD_STEPS: readonly WizardStep[] = [
  {
    key: 'client',
    label: 'العميل',
    controls: ['paymentType', 'clientId', 'representativeId', 'representativeCommissionPercent', 'dateOfSale'],
  },
  { key: 'items', label: 'الأصناف', controls: ['items', 'supplierId'] },
  {
    key: 'payment',
    label: 'الدفع / الأقساط',
    controls: ['cashPrice', 'treasuryId', 'downPayment', 'firstInstallmentDate', 'notes', ...INSTALLMENT_ONLY_CONTROLS],
  },
  { key: 'review', label: 'مراجعة', controls: [] },
];

const CONTROL_LABELS: Readonly<Record<string, string>> = {
  paymentType: 'نوع العقد',
  clientId: 'العميل',
  representativeCommissionPercent: 'نسبة المندوب %',
  dateOfSale: 'تاريخ البيع',
  items: 'بيانات الأصناف',
  cashPrice: 'سعر البيع الكاش',
  downPayment: 'المقدم',
  profitRate: 'نسبة الربح',
  installmentsCount: 'عدد الأقساط',
  paymentFrequency: 'طريقة التقسيط',
  firstInstallmentDate: 'تاريخ أول قسط',
  treasuryId: 'الخزينة',
};

/**
 * Direct contract (free-text items, no warehouse) as a 4-step wizard:
 * العميل ← الأصناف ← الدفع/الأقساط ← مراجعة.
 *
 * Nothing is persisted between steps — the review step sends ONE
 * `POST /dashboard/contracts/direct` (or `PUT /dashboard/contracts/direct/{id}`).
 * The supplier invoice is a local draft sent inside that same request
 * (`supplierInvoice`), so the backend saves contract + invoice atomically and
 * can never leave an orphan invoice behind. A server error is shown on the
 * review step with every entered value intact.
 *
 * Edit mode: the linked invoice is only sent when the operator edits it;
 * otherwise it is omitted and the backend leaves it unchanged.
 */
@Component({
  selector: 'app-direct-contract-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    ModalComponent,
    FormErrorComponent,
    SearchableSelectComponent,
    CurrencyArPipe,
    ContractPrintModalComponent,
    SupplierInvoiceDraftModalComponent,
    ContractTypeSelectorComponent,
  ],
  templateUrl: './direct-contract-modal.component.html',
  styleUrl: './direct-contract-modal.component.scss',
})
export class DirectContractModalComponent {
  // ── inputs / outputs ──
  readonly open = input.required<boolean>();
  readonly editId = input<number | null>(null);

  readonly closed = output<void>();
  readonly created = output<CreatedDirectContract>();
  readonly updated = output<void>();

  // ── deps ──
  private readonly fb = inject(FormBuilder);
  private readonly contractsService = inject(ContractsService);
  private readonly customersService = inject(CustomersService);
  private readonly treasuryService = inject(TreasuryService);
  private readonly repsService = inject(RepsService);
  private readonly suppliersService = inject(SuppliersService);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);

  // ── state ──
  protected readonly submitting = signal(false);
  protected readonly loadingLookups = signal(false);
  protected readonly loadingDetails = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly lookupsLoaded = signal(false);
  protected readonly isEditMode = computed(() => this.editId() !== null);
  protected readonly printContractId = signal<number | null>(null);
  private pendingCreated: CreatedDirectContract | null = null;
  private prefilling = false;

  /** Admin-only: a representative's own contracts always use their default rate. */
  protected readonly isAdmin = computed(() => this.auth.currentUser()?.role !== 'Representative');

  // ── wizard ──
  protected readonly steps = WIZARD_STEPS;
  protected readonly stepIndex = signal(0);
  /** Furthest step reached — earlier steps stay clickable in the stepper. */
  protected readonly maxReached = signal(0);
  protected readonly currentStep = computed(() => WIZARD_STEPS[this.stepIndex()]);
  protected readonly isLastStep = computed(() => this.stepIndex() === WIZARD_STEPS.length - 1);
  /** The supplier-invoice shortcut opens once, on the first visit to الأصناف. */
  private invoicePrompted = false;

  // ── supplier invoice (saved with the contract, same transaction) ──
  protected readonly invoiceModalOpen = signal(false);
  /** Invoice to send with the contract; `null` = send none (edit: keep the linked one as-is). */
  protected readonly invoiceDraft = signal<SupplierInvoiceDraft | null>(null);
  /** Invoice already linked to the contract being edited. */
  protected readonly linkedInvoice = signal<LinkedSupplierInvoice | null>(null);

  // ── lookup data ──
  protected readonly clients = signal<DashboardClient[]>([]);
  protected readonly treasuries = signal<TreasuryLookupItem[]>([]);
  protected readonly representatives = signal<LookupItem[]>([]);
  protected readonly suppliers = signal<LookupItem[]>([]);

  protected readonly frequencies: { value: ContractPaymentFrequency; label: string }[] = [
    { value: 'Monthly', label: 'شهري' },
    { value: 'Bimonthly', label: 'كل شهرين' },
    { value: 'Quarterly', label: 'ربع سنوي' },
    { value: 'SemiAnnual', label: 'نصف سنوي' },
  ];

  protected readonly clientOptions = computed<SearchableSelectOption[]>(() =>
    this.clients().map((c) => ({ value: c.id, label: c.fullName, hint: c.phoneNumber })),
  );
  protected readonly treasuryOptions = computed<SearchableSelectOption[]>(() =>
    this.treasuries().map(toTreasuryOption),
  );
  protected readonly representativeOptions = computed<SearchableSelectOption[]>(() =>
    this.representatives().map((r) => ({ value: r.id, label: r.name })),
  );
  protected readonly supplierOptions = computed<SearchableSelectOption[]>(() =>
    this.suppliers().map((s) => ({ value: s.id, label: s.name })),
  );

  // ── form ──
  protected readonly form = this.fb.nonNullable.group({
    paymentType: [PaymentType.Installment, [Validators.required]],
    clientId: this.fb.control<number | null>(null, [Validators.required]),
    items: this.fb.array([this.createItemGroup()]),
    dateOfSale: [this.todayStr(), [Validators.required]],
    cashPrice: this.fb.control<number | null>(null, [Validators.required, Validators.min(0.01)]),
    downPayment: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
    profitRate: [20, [Validators.required, Validators.min(0), Validators.max(100)]],
    installmentsCount: [12, [Validators.required, Validators.min(1), Validators.max(120)]],
    installmentAmount: [{ value: 0, disabled: true }],
    isCustomInstallmentAmount: [false],
    paymentFrequency: ['Monthly' as ContractPaymentFrequency, [Validators.required]],
    firstInstallmentDate: [this.nextMonthStr(), [Validators.required]],
    treasuryId: this.fb.control<number | null>(null, [Validators.required]),
    representativeId: this.fb.control<number | null>(null),
    representativeCommissionPercent: this.fb.control<number | null>(null, COMMISSION_PERCENT_VALIDATORS),
    supplierId: this.fb.control<number | null>(null),
    notes: [''],
  });

  // ── reactive summary ──
  private readonly values = toSignal(this.form.valueChanges, {
    initialValue: this.form.getRawValue(),
  });

  protected readonly isCash = computed(() => this.values().paymentType === PaymentType.Cash);

  /** Cash باقي = سعر الكاش − المدفوع (never negative). */
  protected readonly cashRemaining = computed(() => {
    const v = this.values();
    return Math.max(0, Number(v.cashPrice ?? 0) - Number(v.downPayment ?? 0));
  });

  /** The paid amount cannot exceed the cash sale price. */
  protected readonly downPaymentExceedsCash = computed(() => {
    const v = this.values();
    return this.isCash() && Number(v.downPayment ?? 0) > Number(v.cashPrice ?? 0) + 1e-6;
  });
  protected readonly showCommission = computed(
    () => this.isAdmin() && Number(this.values().representativeId ?? 0) > 0,
  );

  protected readonly summary = computed(() => {
    const v = this.form.getRawValue();
    this.values(); // dependency
    const cashPrice = Number(v.cashPrice ?? 0);
    const cash = v.paymentType === PaymentType.Cash;
    // Cash is paid in two parts: downPayment = المدفوع الآن, afterDown = الباقي.
    const downPayment = Number(v.downPayment ?? 0);
    const profitRate = cash ? 0 : Number(v.profitRate ?? 0);
    const count = Math.max(1, Number(v.installmentsCount ?? 1));
    const afterDown = Math.max(0, cashPrice - downPayment);
    const profitAmount = afterDown * (profitRate / 100);
    const totalAmount = cash ? cashPrice : afterDown + profitAmount;
    const installmentAmt = totalAmount / count;
    const items = (v.items ?? []) as Array<{ purchasePrice?: number | null; quantity?: number | null }>;
    const totalCost = items.reduce(
      (sum, item) => sum + Number(item?.purchasePrice ?? 0) * Math.max(1, Number(item?.quantity ?? 1)),
      0,
    );
    const totalQuantity = items.reduce((sum, item) => sum + Math.max(1, Number(item?.quantity ?? 1)), 0);
    return {
      cashPrice,
      downPayment,
      afterDown,
      profitRate,
      profitAmount,
      totalAmount,
      installmentAmt,
      count,
      totalCost,
      totalQuantity,
      grossProfit: cashPrice - totalCost,
    };
  });

  /** Human-readable values for the review step. */
  protected readonly review = computed(() => {
    this.values();
    const v = this.form.getRawValue();
    const nameOf = (list: LookupItem[], id: number | null | undefined) =>
      list.find((x) => x.id === Number(id))?.name ?? null;
    return {
      typeLabel: paymentTypeLabel(v.paymentType),
      client: this.clients().find((c) => c.id === Number(v.clientId))?.fullName ?? '—',
      representative: nameOf(this.representatives(), v.representativeId) ?? 'الإدارة',
      commission: readCommissionPercent(this.form.controls.representativeCommissionPercent),
      supplier: nameOf(this.suppliers(), v.supplierId),
      treasury: nameOf(this.treasuries(), v.treasuryId) ?? '—',
      frequency: this.frequencies.find((f) => f.value === v.paymentFrequency)?.label ?? '—',
      dateOfSale: v.dateOfSale,
      firstInstallmentDate: v.firstInstallmentDate,
      notes: v.notes?.trim() || null,
      items: (v.items ?? []) as DirectContractItem[],
    };
  });

  /**
   * What the invoice modal opens with: the pending draft, else (edit mode) the
   * linked invoice re-expressed as a draft from the contract's current lines.
   */
  protected readonly invoiceSeed = computed<SupplierInvoiceDraft | null>(() => {
    const draft = this.invoiceDraft();
    if (draft) return draft;
    const linked = this.linkedInvoice();
    if (!linked) return null;
    this.values();
    return {
      supplierId: linked.supplierId,
      invoiceDate: this.form.controls.dateOfSale.value,
      paidAmount: linked.paidAmount,
      treasuryId: linked.treasuryId,
      notes: null,
      items: this.currentItems().map((it) => ({
        productName: it.productName,
        quantity: it.quantity,
        unitPrice: it.purchasePrice,
        discountAmount: 0,
      })),
    };
  });

  /** Invoice card shown on the items/review steps (pending draft wins over the linked one). */
  protected readonly invoiceCard = computed(() => {
    const draft = this.invoiceDraft();
    const linked = this.linkedInvoice();
    if (!draft && !linked) return null;
    const total = draft ? supplierInvoiceNetTotal(draft.items) : linked!.totalAmount;
    const paid = draft ? draft.paidAmount : linked!.paidAmount;
    const supplierId = draft?.supplierId ?? linked!.supplierId;
    const treasuryId = draft ? draft.treasuryId : linked!.treasuryId;
    return {
      invoiceNumber: linked?.invoiceNumber ?? null,
      pending: draft !== null,
      supplier: this.suppliers().find((x) => x.id === supplierId)?.name ?? `#${supplierId}`,
      treasury: treasuryId ? (this.treasuries().find((x) => x.id === treasuryId)?.name ?? `#${treasuryId}`) : null,
      total,
      paid,
      remaining: Math.max(0, Math.round((total - paid) * 100) / 100),
    };
  });

  /** The contract's supplier follows its invoice — free to pick only when there is none. */
  protected readonly supplierLockedByInvoice = computed(
    () => this.invoiceDraft() !== null || this.linkedInvoice() !== null,
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.goToStep(0, true);
        if (!this.lookupsLoaded()) this.loadLookups();
      });
    });

    effect(() => {
      const id = this.editId();
      if (!id) return;
      // `untracked`: a cached response patches the form synchronously here,
      // and nothing read while doing so may become a dependency of this effect.
      untracked(() => this.loadDetails(id));
    });

    this.form.controls.isCustomInstallmentAmount.valueChanges.subscribe((custom) => {
      this.syncInstallmentControlState(custom);
    });
    this.form.controls.paymentType.valueChanges.subscribe((type) => this.onPaymentTypeChange(type));
    this.form.controls.representativeId.valueChanges.subscribe((id) => {
      if (!this.prefilling) this.prefillCommission(id);
    });
    this.form.valueChanges.subscribe(() => this.recalculateInstallment());
    this.syncInstallmentControlState(false);

    effect(() => {
      const ctrl = this.form.controls.supplierId;
      if (this.supplierLockedByInvoice()) ctrl.disable({ emitEvent: false });
      else ctrl.enable({ emitEvent: false });
    });
  }

  // ── wizard navigation ──

  /** Validates the current step, then advances. */
  protected next(): void {
    if (this.currentStep().key === 'items' && !this.hasAnyItem()) {
      this.toast.error('أضف فاتورة المورد أولاً لتعبئة أصناف العقد.');
      return;
    }
    const invalid = this.firstInvalidInStep(this.currentStep());
    if (invalid) {
      this.markStepTouched(this.currentStep());
      this.toast.error(invalid);
      return;
    }
    if (this.currentStep().key === 'payment' && this.downPaymentExceedsCash()) {
      this.toast.error('المبلغ المدفوع لا يمكن أن يتجاوز سعر البيع في العقد الكاش.');
      return;
    }
    if (this.currentStep().key === 'payment' && this.customInstallmentOverflows()) {
      this.toast.error('قيمة القسط المدخلة أكبر من إجمالي العقد المتوقع لعدد الأقساط المحدد.');
      return;
    }
    this.goToStep(this.stepIndex() + 1);
  }

  protected back(): void {
    if (this.stepIndex() > 0) this.goToStep(this.stepIndex() - 1);
  }

  /** Stepper click — only steps already reached are reachable. */
  protected jumpTo(index: number): void {
    if (index <= this.maxReached() && !this.submitting()) this.goToStep(index);
  }

  private goToStep(index: number, reset = false): void {
    const bounded = Math.max(0, Math.min(index, WIZARD_STEPS.length - 1));
    this.stepIndex.set(bounded);
    this.maxReached.set(reset ? bounded : Math.max(this.maxReached(), bounded));
    if (reset) {
      this.invoicePrompted = false;
      this.serverError.set(null);
    }
    // Creating a direct contract usually starts from the supplier's invoice —
    // offer it the first time the operator reaches the items step.
    if (WIZARD_STEPS[bounded].key === 'items' && !this.isEditMode() && !this.invoicePrompted) {
      this.invoicePrompted = true;
      if (!this.hasAnyItem()) this.invoiceModalOpen.set(true);
    }
  }

  private firstInvalidInStep(step: WizardStep): string | null {
    for (const name of step.controls) {
      const ctrl = this.form.get(name);
      if (ctrl && ctrl.enabled && ctrl.invalid) {
        return `يرجى مراجعة الحقل: ${CONTROL_LABELS[name] ?? name}`;
      }
    }
    return null;
  }

  private markStepTouched(step: WizardStep): void {
    for (const name of step.controls) this.form.get(name)?.markAllAsTouched();
  }

  private hasAnyItem(): boolean {
    return this.itemsArray.controls.some((g) => !!String(g.get('productName')?.value ?? '').trim());
  }

  // ── FormArray helpers ──

  get itemsArray(): FormArray {
    return this.form.get('items') as FormArray;
  }

  private createItemGroup(): FormGroup {
    return this.fb.nonNullable.group({
      productName: ['', [Validators.required, Validators.maxLength(200)]],
      purchasePrice: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
      quantity: this.fb.control<number | null>(null, [Validators.required, Validators.min(0.001)]),
    });
  }

  /** Item total for a single product row: cost × quantity. */
  protected itemLineTotal(index: number): number {
    const group = this.itemsArray.at(index);
    const price = Number(group?.get('purchasePrice')?.value ?? 0);
    const qty = Number(group?.get('quantity')?.value ?? 0);
    return price * qty;
  }

  protected addItem(): void {
    this.itemsArray.push(this.createItemGroup());
  }

  protected removeItem(index: number): void {
    if (this.itemsArray.length <= 1) return;
    this.itemsArray.removeAt(index);
  }

  protected getItemControl(index: number, field: string): AbstractControl | null {
    return this.itemsArray.at(index)?.get(field) ?? null;
  }

  // ── supplier invoice draft ──

  protected openInvoiceModal(): void {
    this.invoiceModalOpen.set(true);
  }

  protected closeInvoiceModal(): void {
    this.invoiceModalOpen.set(false);
  }

  /**
   * Keeps the confirmed invoice as a draft (nothing is saved yet) and mirrors
   * its lines into the contract items, so the contract cost and the invoice
   * always match. Attaches the supplier and suggests a cash price.
   */
  protected onInvoiceConfirmed(draft: SupplierInvoiceDraft): void {
    this.invoiceModalOpen.set(false);
    this.invoiceDraft.set(draft);

    this.itemsArray.clear();
    for (const line of draft.items) {
      const group = this.createItemGroup();
      group.patchValue({
        productName: line.productName,
        purchasePrice: line.unitPrice,
        quantity: line.quantity,
      });
      this.itemsArray.push(group);
    }
    if (this.itemsArray.length === 0) this.addItem();

    this.form.patchValue({
      supplierId: draft.supplierId,
      cashPrice: this.form.controls.cashPrice.value || supplierInvoiceNetTotal(draft.items) || null,
    });

    this.toast.success('تم إرفاق فاتورة المورد — ستُحفظ مع العقد');
  }

  /**
   * Drops the pending draft. On create the contract then has no invoice and
   * no items; on edit the linked invoice is kept unchanged.
   */
  protected discardInvoiceDraft(): void {
    if (!this.invoiceDraft()) return;
    this.invoiceDraft.set(null);
    if (!this.isEditMode()) {
      this.itemsArray.clear();
      this.addItem();
      this.form.controls.supplierId.setValue(null);
    }
  }

  // ── submit (review step only) ──

  protected onSubmit(): void {
    if (this.submitting()) return;

    // Defensive: re-validate every step and land on the first broken one.
    for (let i = 0; i < WIZARD_STEPS.length; i++) {
      const message = this.firstInvalidInStep(WIZARD_STEPS[i]);
      if (message) {
        this.markStepTouched(WIZARD_STEPS[i]);
        this.goToStep(i);
        this.toast.error(message);
        return;
      }
    }
    if (this.downPaymentExceedsCash()) {
      this.goToStep(WIZARD_STEPS.findIndex((s) => s.key === 'payment'));
      this.toast.error('المبلغ المدفوع لا يمكن أن يتجاوز سعر البيع في العقد الكاش.');
      return;
    }
    if (this.customInstallmentOverflows()) {
      this.goToStep(WIZARD_STEPS.findIndex((s) => s.key === 'payment'));
      this.toast.error('قيمة القسط المدخلة أكبر من إجمالي العقد المتوقع لعدد الأقساط المحدد.');
      return;
    }
    const invoiceError = this.invoiceDraftError();
    if (invoiceError) {
      this.goToStep(WIZARD_STEPS.findIndex((s) => s.key === 'items'));
      this.toast.error(invoiceError);
      return;
    }

    const payload = this.toFormState();
    this.serverError.set(null);
    this.submitting.set(true);

    const id = this.editId();
    if (id) {
      this.contractsService
        .updateDirect(id, payload)
        .pipe(finalize(() => this.submitting.set(false)))
        .subscribe({
          next: (res) => {
            this.toast.success(this.savedMessage('تم تعديل العقد المباشر بنجاح', res));
            this.resetForm();
            this.updated.emit();
          },
          // Stay on the review step with everything the user typed.
          error: (err: ApiError) => this.serverError.set(apiErrorToMessage(err, 'تعذّر تعديل العقد')),
        });
      return;
    }

    this.contractsService
      .createDirect(payload)
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
        next: (res) => {
          this.toast.success(this.savedMessage('تم إنشاء العقد المباشر بنجاح', res));
          this.resetForm();
          this.pendingCreated = res;
          this.printContractId.set(res.id);
        },
        error: (err: ApiError) => this.serverError.set(apiErrorToMessage(err, 'تعذّر إنشاء العقد')),
      });
  }

  protected close(): void {
    if (this.submitting()) return;
    this.closed.emit();
  }

  protected closePrintModal(): void {
    this.printContractId.set(null);
    if (this.pendingCreated) {
      this.created.emit(this.pendingCreated);
      this.pendingCreated = null;
    }
  }

  protected isInvalid(field: string): boolean {
    const ctrl = this.form.get(field);
    return !!ctrl && ctrl.invalid && (ctrl.dirty || ctrl.touched);
  }

  // ── internals ──

  private toFormState(): DirectContractFormState {
    const raw = this.form.getRawValue();
    return {
      paymentType: raw.paymentType,
      clientId: Number(raw.clientId),
      items: (raw.items as DirectContractItem[]).map((item) => ({
        productName: String(item.productName ?? '').trim(),
        purchasePrice: Number(item.purchasePrice ?? 0),
        quantity: Number(item.quantity ?? 1),
      })),
      dateOfSale: dateInputToIso(raw.dateOfSale),
      cashPrice: Number(raw.cashPrice),
      treasuryId: Number(raw.treasuryId),
      downPayment: Number(raw.downPayment ?? 0),
      profitRate: Number(raw.profitRate),
      installmentsCount: Number(raw.installmentsCount),
      installmentAmount: Number(raw.installmentAmount),
      paymentFrequency: raw.paymentFrequency,
      firstInstallmentDate: dateInputToIso(raw.firstInstallmentDate),
      isCustomInstallmentAmount: !!raw.isCustomInstallmentAmount,
      representativeId: raw.representativeId ? Number(raw.representativeId) : null,
      representativeCommissionPercent: this.isAdmin()
        ? readCommissionPercent(this.form.controls.representativeCommissionPercent)
        : null,
      supplierId: raw.supplierId ? Number(raw.supplierId) : null,
      supplierInvoice: this.buildSupplierInvoice(raw.dateOfSale),
      notes: raw.notes?.trim() || undefined,
    };
  }

  /** The pending draft as a request object (omitted when there is none). */
  private buildSupplierInvoice(dateOfSale: string): DirectContractFormState['supplierInvoice'] {
    const draft = this.invoiceDraft();
    if (!draft) return undefined;
    return {
      ...draft,
      invoiceDate: dateInputToIso(draft.invoiceDate || dateOfSale),
    };
  }

  /** Client-side mirror of the backend `supplierInvoice` rules. */
  private invoiceDraftError(): string | null {
    const draft = this.invoiceDraft();
    if (!draft) return null;
    if (!draft.supplierId) return 'اختر مورد فاتورة المشتريات.';
    if (draft.paidAmount < 0) return 'المبلغ المدفوع للمورد لا يمكن أن يكون سالبًا.';
    if (draft.paidAmount > supplierInvoiceNetTotal(draft.items)) {
      return 'المبلغ المدفوع للمورد لا يمكن أن يتجاوز إجمالي الفاتورة.';
    }
    if (draft.paidAmount > 0 && !draft.treasuryId) return 'اختر الخزنة التي يُصرف منها المبلغ المدفوع للمورد.';
    return null;
  }

  private savedMessage(base: string, res: CreatedDirectContract | null | undefined): string {
    const number = res?.supplierInvoice?.invoiceNumber;
    return number ? `${base} — فاتورة المورد ${number}` : base;
  }

  private currentItems(): DirectContractItem[] {
    return (this.form.getRawValue().items as DirectContractItem[]).map((item) => ({
      productName: String(item.productName ?? '').trim(),
      purchasePrice: Number(item.purchasePrice ?? 0),
      quantity: Number(item.quantity ?? 1),
    }));
  }

  private onPaymentTypeChange(type: PaymentType): void {
    applyPaymentTypeToForm(this.form, type);
    if (type === PaymentType.Installment) {
      // آجل starts with no المقدم; let the operator enter it.
      if (!this.prefilling) this.form.controls.downPayment.setValue(null, { emitEvent: false });
      this.syncInstallmentControlState(this.form.controls.isCustomInstallmentAmount.value);
    } else if (!this.prefilling) {
      // Cash defaults to paid-in-full: المدفوع = سعر الكاش. The operator lowers
      // it when part of the price stays outstanding (باقي).
      const cashPrice = Number(this.form.controls.cashPrice.value ?? 0);
      this.form.controls.downPayment.setValue(cashPrice || null, { emitEvent: false });
    }
  }

  /** Seeds the override with the representative's default rate (still editable). */
  private prefillCommission(repId: number | null): void {
    const ctrl = this.form.controls.representativeCommissionPercent;
    if (!repId || !this.isAdmin()) {
      ctrl.setValue(null, { emitEvent: false });
      return;
    }
    repDefaultCommission(this.repsService, Number(repId)).subscribe((pct) => {
      if (Number(this.form.controls.representativeId.value) === Number(repId)) {
        ctrl.setValue(pct, { emitEvent: false });
      }
    });
  }

  private loadLookups(): void {
    this.loadingLookups.set(true);

    forkJoin({
      clients: this.customersService.listAllClients().pipe(catchError(() => of([] as DashboardClient[]))),
      treasuries: this.treasuryService.lookup().pipe(catchError(() => of([] as TreasuryLookupItem[]))),
      reps: this.repsService.lookup().pipe(catchError(() => of([] as LookupItem[]))),
      suppliers: this.suppliersService.lookup().pipe(catchError(() => of([] as LookupItem[]))),
    })
      .pipe(finalize(() => this.loadingLookups.set(false)))
      .subscribe({
        next: (res) => {
          this.clients.set(res.clients);
          this.treasuries.set(res.treasuries);
          this.representatives.set(res.reps);
          this.suppliers.set(res.suppliers);
          this.lookupsLoaded.set(true);
        },
        error: () => this.toast.error('حدث خطأ أثناء تحميل البيانات'),
      });
  }

  private loadDetails(id: number): void {
    this.loadingDetails.set(true);
    this.contractsService.getDetails(id).subscribe({
      next: (d) => {
        this.loadingDetails.set(false);

        const paymentType = toPaymentType(d.contract.paymentType);
        const cash = paymentType === PaymentType.Cash;

        this.prefilling = true;
        this.invoiceDraft.set(null);
        this.linkedInvoice.set(d.supplierInvoice ?? null);
        this.itemsArray.clear();
        const sourceItems = d.items.length > 0 ? d.items : [{ productName: '', purchasePrice: 0, quantity: 1 }];
        sourceItems.forEach((item) => {
          const group = this.createItemGroup();
          group.patchValue({
            productName: item.productName ?? '',
            purchasePrice: item.purchasePrice ?? 0,
            quantity: item.quantity ?? 1,
          });
          this.itemsArray.push(group);
        });

        this.form.patchValue({
          paymentType,
          clientId: d.client.id,
          dateOfSale: d.contract.dateOfSale.split('T')[0],
          cashPrice: d.contract.cashPrice,
          downPayment: d.contract.downPayment,
          profitRate: d.contract.profitRate,
          installmentsCount: d.contract.installmentsCount,
          paymentFrequency: d.contract.paymentFrequency as ContractPaymentFrequency,
          firstInstallmentDate: d.contract.firstInstallmentDate?.split('T')[0] ?? this.nextMonthStr(),
          treasuryId: Number(d.contract.treasuryId),
          representativeId: d.representative?.id ?? null,
          representativeCommissionPercent: d.contract.representativeCommissionPercent ?? null,
          supplierId: d.supplierInvoice?.supplierId ?? d.supplier?.id ?? null,
          notes: d.contract.notes || '',
          isCustomInstallmentAmount: Boolean((d.contract as { isCustomInstallmentAmount?: boolean }).isCustomInstallmentAmount),
        }, { emitEvent: false });
        this.prefilling = false;
        applyPaymentTypeToForm(this.form, paymentType);
        this.form.controls.installmentAmount.setValue(d.contract.installmentAmount, { emitEvent: false });
        if (!cash) this.syncInstallmentControlState(this.form.controls.isCustomInstallmentAmount.value);
      },
      error: () => {
        this.loadingDetails.set(false);
        this.toast.error('تعذّر تحميل تفاصيل العقد');
      },
    });
  }

  protected getLastInstallmentPreview(): number {
    if (!this.form.controls.isCustomInstallmentAmount.value) return 0;

    const { totalAmount, count } = this.summary();
    const installmentAmount = Number(this.form.controls.installmentAmount.value ?? 0);
    return totalAmount - (Math.max(0, count - 1) * installmentAmount);
  }

  private customInstallmentOverflows(): boolean {
    return !this.isCash() && !!this.form.controls.isCustomInstallmentAmount.value && this.getLastInstallmentPreview() < 0;
  }

  private recalculateInstallment(): void {
    if (this.form.controls.paymentType.value === PaymentType.Cash) return;
    if (this.form.controls.isCustomInstallmentAmount.value) return;

    const cashPrice = Number(this.form.controls.cashPrice.value ?? 0);
    const downPayment = Number(this.form.controls.downPayment.value ?? 0);
    const profitRate = Number(this.form.controls.profitRate.value ?? 0);
    const count = Math.max(1, Number(this.form.controls.installmentsCount.value ?? 1));
    const remaining = cashPrice - downPayment;
    if (remaining <= 0) {
      this.form.controls.installmentAmount.setValue(0, { emitEvent: false });
      return;
    }
    const totalWithProfit = remaining * (1 + profitRate / 100);
    this.form.controls.installmentAmount.setValue(
      Number((totalWithProfit / count).toFixed(2)),
      { emitEvent: false },
    );
  }

  private syncInstallmentControlState(isCustom: boolean | null | undefined): void {
    const amountCtrl = this.form.controls.installmentAmount;
    if (this.form.controls.paymentType.value === PaymentType.Cash) return;

    if (isCustom) {
      amountCtrl.enable({ emitEvent: false });
      if (Number(amountCtrl.value ?? 0) <= 0) this.recalculateInstallment();
      return;
    }

    amountCtrl.disable({ emitEvent: false });
    this.recalculateInstallment();
  }

  private resetForm(): void {
    this.invoiceDraft.set(null);
    this.linkedInvoice.set(null);
    while (this.itemsArray.length > 1) this.itemsArray.removeAt(1);
    this.form.reset({
      paymentType: PaymentType.Installment,
      clientId: null,
      dateOfSale: this.todayStr(),
      cashPrice: null,
      downPayment: null,
      profitRate: 20,
      installmentsCount: 12,
      installmentAmount: 0,
      isCustomInstallmentAmount: false,
      paymentFrequency: 'Monthly',
      firstInstallmentDate: this.nextMonthStr(),
      treasuryId: null,
      representativeId: null,
      representativeCommissionPercent: null,
      supplierId: null,
      notes: '',
    });
    applyPaymentTypeToForm(this.form, PaymentType.Installment);
    this.syncInstallmentControlState(false);
    this.itemsArray.at(0)?.reset({ productName: '', purchasePrice: null, quantity: null });
    this.serverError.set(null);
    this.goToStep(0, true);
  }

  private todayStr(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private nextMonthStr(): string {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}
