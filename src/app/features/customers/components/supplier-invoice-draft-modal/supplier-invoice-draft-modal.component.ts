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
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';

import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { FormErrorComponent } from '../../../../shared/components/form-error/form-error.component';
import {
  SearchableSelectComponent,
  SearchableSelectOption,
} from '../../../../shared/components/searchable-select/searchable-select.component';
import { PreciseCurrencyArPipe } from '../../../../shared/pipes/decimal-ar.pipe';
import {
  MIN_QUANTITY,
  MONEY_DECIMALS,
  MONEY_STEP,
  QUANTITY_DECIMALS,
  QUANTITY_STEP,
  lineNet,
  maxDecimalsValidator,
  parseDecimal,
  roundMoney,
  roundQuantity,
} from '../../../../shared/utils/decimal.util';
import { ToastService } from '../../../../core/services/toast.service';
import { LookupItem } from '../../../../core/models/lookup.model';

import { SuppliersService } from '../../../suppliers/services/suppliers.service';
import { TreasuryService } from '../../../treasury/services/treasury.service';
import { TreasuryLookupItem } from '../../../treasury/models/treasury-lookup.model';
import { toTreasuryOption } from '../../../treasury/utils/treasury-lookup.util';
import { SupplierInvoiceDraft } from '../../../contracts/models/contract.model';

interface LineFormShape {
  productName: FormControl<string>;
  quantity: FormControl<number | null>;
  unitPrice: FormControl<number | null>;
  discountAmount: FormControl<number | null>;
}

/**
 * Supplier-invoice editor embedded in the direct-contract wizard.
 *
 * It persists NOTHING: on confirm it emits a {@link SupplierInvoiceDraft} that
 * the wizard sends inside the contract request (`supplierInvoice`), so the
 * backend saves the contract and its invoice in one transaction. This is what
 * prevents the orphan invoice the old two-request flow left behind when the
 * contract failed or was cancelled.
 *
 * Free-text lines only (no product/warehouse): a direct contract never touches
 * the catalog or inventory. Re-opening with `[draft]` edits the pending invoice.
 */
@Component({
  selector: 'app-supplier-invoice-draft-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    ModalComponent,
    FormErrorComponent,
    SearchableSelectComponent,
    PreciseCurrencyArPipe,
  ],
  templateUrl: './supplier-invoice-draft-modal.component.html',
  styleUrl: './supplier-invoice-draft-modal.component.scss',
})
export class SupplierInvoiceDraftModalComponent {
  // ── inputs / outputs ──
  readonly open = input.required<boolean>();
  /** Invoice being edited; `null` starts a blank one. */
  readonly draft = input<SupplierInvoiceDraft | null>(null);
  /** Pre-selects the supplier of a blank invoice. */
  readonly supplierId = input<number | null>(null);
  /** Default invoice date (`yyyy-MM-dd`) of a blank invoice — the contract's sale date. */
  readonly defaultDate = input<string | null>(null);

  readonly closed = output<void>();
  readonly confirmed = output<SupplierInvoiceDraft>();

  // ── deps ──
  private readonly fb = inject(FormBuilder);
  private readonly suppliersService = inject(SuppliersService);
  private readonly treasuryService = inject(TreasuryService);
  private readonly toast = inject(ToastService);

  // ── lookups ──
  protected readonly suppliers = signal<LookupItem[]>([]);
  protected readonly treasuries = signal<TreasuryLookupItem[]>([]);
  protected readonly loadingRefs = signal(false);
  private lookupsLoaded = false;

  protected readonly supplierOptions = computed<SearchableSelectOption[]>(() =>
    this.suppliers().map((s) => ({ value: s.id, label: s.name })),
  );
  protected readonly treasuryOptions = computed<SearchableSelectOption[]>(() =>
    this.treasuries().map(toTreasuryOption),
  );

  protected readonly quantityStep = QUANTITY_STEP;
  protected readonly moneyStep = MONEY_STEP;
  protected readonly isEdit = computed(() => this.draft() !== null);

  // ── form ──
  protected readonly form = this.fb.nonNullable.group({
    supplierId: this.fb.control<number | null>(null, [Validators.required]),
    treasuryId: this.fb.control<number | null>(null),
    invoiceDate: [todayIso(), [Validators.required]],
    paidAmount: [0, [Validators.required, Validators.min(0), maxDecimalsValidator(MONEY_DECIMALS)]],
    notes: [''],
    items: this.fb.array<FormGroup<LineFormShape>>([this.createItemGroup()]),
  });

  protected get items(): FormArray<FormGroup<LineFormShape>> {
    return this.form.controls.items;
  }

  /**
   * Bumps on every line / paid-amount change. The summary computeds read plain
   * form values — invisible to signal tracking — so each reads this first.
   */
  private readonly linesTick = signal(0);

  // ── computed summary ──
  protected readonly subtotal = computed(() => {
    this.linesTick();
    return roundMoney(
      this.items.controls.reduce((sum, ctrl) => {
        const { quantity, unitPrice } = ctrl.getRawValue();
        return sum + (parseDecimal(quantity) ?? 0) * (parseDecimal(unitPrice) ?? 0);
      }, 0),
    );
  });

  protected readonly discountAmount = computed(() => {
    this.linesTick();
    return roundMoney(
      this.items.controls.reduce(
        (sum, ctrl) => sum + (parseDecimal(ctrl.controls.discountAmount.value) ?? 0),
        0,
      ),
    );
  });

  protected readonly grandTotal = computed(() =>
    roundMoney(Math.max(0, this.subtotal() - this.discountAmount())),
  );

  protected readonly paidAmount = computed(() => {
    this.linesTick();
    return roundMoney(parseDecimal(this.form.controls.paidAmount.value) ?? 0);
  });

  protected readonly remaining = computed(() =>
    roundMoney(Math.max(0, this.grandTotal() - this.paidAmount())),
  );

  protected readonly paidExceedsTotal = computed(() => this.paidAmount() > this.grandTotal());
  protected readonly treasuryRequired = computed(() => this.paidAmount() > 0);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.seedForm(this.draft());
        if (!this.lookupsLoaded) this.loadLookups();
      });
    });

    this.form.controls.paidAmount.valueChanges.subscribe(() =>
      this.linesTick.update((v) => v + 1),
    );
  }

  // ─────────── lookups ───────────

  private loadLookups(): void {
    this.lookupsLoaded = true;
    this.loadingRefs.set(true);

    forkJoin({
      suppliers: this.suppliersService.lookup().pipe(catchError(() => of([] as LookupItem[]))),
      treasuries: this.treasuryService.lookup().pipe(catchError(() => of([] as TreasuryLookupItem[]))),
    })
      .pipe(finalize(() => this.loadingRefs.set(false)))
      .subscribe((res) => {
        this.suppliers.set(res.suppliers);
        this.treasuries.set(res.treasuries);
      });
  }

  // ─────────── line management ───────────

  private createItemGroup(): FormGroup<LineFormShape> {
    const money = [Validators.required, Validators.min(0), maxDecimalsValidator(MONEY_DECIMALS)];
    return this.fb.group<LineFormShape>({
      productName: this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(200)]),
      quantity: this.fb.control<number | null>(1, [
        Validators.required,
        Validators.min(MIN_QUANTITY),
        maxDecimalsValidator(QUANTITY_DECIMALS),
      ]),
      unitPrice: this.fb.control<number | null>(0, money),
      discountAmount: this.fb.control<number | null>(0, money),
    });
  }

  protected addLine(): void {
    this.items.push(this.createItemGroup());
    this.linesTick.update((v) => v + 1);
  }

  protected removeLine(idx: number): void {
    if (this.items.length <= 1) return;
    this.items.removeAt(idx);
    this.linesTick.update((v) => v + 1);
  }

  protected onLineFieldChange(
    idx: number,
    field: 'unitPrice' | 'quantity' | 'discountAmount',
    raw: string,
  ): void {
    // Mid-typing states ("2." / "") parse to null — keep the last value.
    const num = parseDecimal(raw);
    if (num === null) return;

    const ctrl = this.items.at(idx);
    ctrl.get(field)?.setValue(num);

    // A line's discount can never exceed its own gross (quantity × unitPrice).
    const { quantity, unitPrice, discountAmount } = ctrl.getRawValue();
    const maxDiscount = roundMoney((parseDecimal(quantity) ?? 0) * (parseDecimal(unitPrice) ?? 0));
    const clamped = Math.min(Math.max(parseDecimal(discountAmount) ?? 0, 0), maxDiscount);
    if (clamped !== discountAmount) {
      ctrl.get('discountAmount')?.setValue(clamped);
    }

    this.linesTick.update((v) => v + 1);
  }

  protected lineTotal(idx: number): number {
    const { quantity, unitPrice, discountAmount } = this.items.at(idx).getRawValue();
    return lineNet(quantity, unitPrice, discountAmount);
  }

  // ─────────── confirm ───────────

  protected confirm(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.warning('أكمل بيانات الفاتورة الناقصة');
      return;
    }
    if (this.paidExceedsTotal()) {
      this.toast.warning('المبلغ المدفوع لا يمكن أن يتجاوز إجمالي الفاتورة');
      return;
    }

    const raw = this.form.getRawValue();
    const paidAmount = this.paidAmount();
    if (paidAmount > 0 && !raw.treasuryId) {
      this.form.controls.treasuryId.markAsTouched();
      this.toast.warning('اختر الخزنة عند تسجيل مبلغ مدفوع');
      return;
    }

    this.confirmed.emit({
      supplierId: Number(raw.supplierId),
      invoiceDate: raw.invoiceDate,
      paidAmount,
      treasuryId: paidAmount > 0 ? Number(raw.treasuryId) : null,
      notes: raw.notes.trim() || null,
      items: raw.items.map((line) => ({
        productName: String(line.productName ?? '').trim(),
        quantity: roundQuantity(parseDecimal(line.quantity) ?? 0),
        unitPrice: roundMoney(parseDecimal(line.unitPrice) ?? 0),
        discountAmount: roundMoney(parseDecimal(line.discountAmount) ?? 0),
      })),
    });
  }

  protected close(): void {
    this.closed.emit();
  }

  // ─────────── internals ───────────

  /** Rebuilds the form from `draft` (or blank). Lines are added after `reset`, which would wipe them. */
  private seedForm(draft: SupplierInvoiceDraft | null): void {
    this.items.clear();
    this.form.reset({
      supplierId: draft?.supplierId ?? this.supplierId() ?? null,
      treasuryId: draft?.treasuryId ?? null,
      invoiceDate: draft?.invoiceDate || this.defaultDate() || todayIso(),
      paidAmount: draft?.paidAmount ?? 0,
      notes: draft?.notes ?? '',
    });

    const lines = draft?.items.length ? draft.items : [null];
    for (const line of lines) {
      const group = this.createItemGroup();
      if (line) group.patchValue(line);
      this.items.push(group);
    }
    this.linesTick.update((v) => v + 1);
  }
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
