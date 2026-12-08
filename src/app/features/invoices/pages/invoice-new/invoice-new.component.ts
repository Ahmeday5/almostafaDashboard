import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import {
  SearchableSelectComponent,
  SearchableSelectOption,
} from '../../../../shared/components/searchable-select/searchable-select.component';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { InvoicesService } from '../../services/invoices.service';
import { Observable } from 'rxjs';
import {
  CreateDirectPurchaseInvoicePayload,
  CreatePurchaseInvoicePayload,
  PurchaseInvoice,
  UpdatePurchaseInvoicePayload,
} from '../../models/invoice.model';
import { WarehouseService } from '../../../warehouse/services/warehouse.service';
import { ProductsService } from '../../../products/services/products.service';
import { SuppliersService } from '../../../suppliers/services/suppliers.service';
import { TreasuryService } from '../../../treasury/services/treasury.service';
import { RepsService } from '../../../reps/services/reps.service';
import { LookupItem } from '../../../../core/models/lookup.model';
import { AuthService } from '../../../../core/services/auth.service';
import { PERMISSIONS } from '../../../../core/constants/permissions.const';
import { ProductFormModalComponent } from '../../../products/components/product-form-modal/product-form-modal.component';
import { Product } from '../../../products/models/product.model';

interface LineFormShape {
  productId: FormControl<number>;
  /** Free-text item name — manual mode, or a typed item in warehouse mode. */
  productName: FormControl<string>;
  /** Warehouse mode: the item is typed by name instead of picked (`productId: 0`). */
  customName: FormControl<boolean>;
  unitPrice: FormControl<number>;
  quantity: FormControl<number>;
  discountAmount: FormControl<number>;
  notes: FormControl<string>;
}

/**
 * `warehouse`: items picked from the catalogue and posted to a warehouse.
 * `manual`: free-text items with no warehouse (the server's "direct"
 * invoice) — always final, never touches inventory.
 */
export type InvoiceMode = 'warehouse' | 'manual';

/** Smallest accepted quantity — fractional quantities are allowed. */
const MIN_QUANTITY = 0.001;

@Component({
  selector: 'app-invoice-new',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    CurrencyArPipe,
    SearchableSelectComponent,
    ProductFormModalComponent,
  ],
  templateUrl: './invoice-new.component.html',
  styleUrl: './invoice-new.component.scss',
})
export class InvoiceNewComponent implements OnInit {
  private readonly fb               = inject(FormBuilder);
  private readonly svc              = inject(InvoicesService);
  private readonly suppliersService = inject(SuppliersService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly productsService  = inject(ProductsService);
  private readonly treasuryService  = inject(TreasuryService);
  private readonly repsService      = inject(RepsService);
  private readonly toast            = inject(ToastService);
  private readonly router           = inject(Router);
  private readonly route            = inject(ActivatedRoute);
  private readonly destroyRef       = inject(DestroyRef);
  private readonly auth             = inject(AuthService);

  /**
   * The product *detail* endpoint (`/dashboard/products/{id}`) is gated by
   * `Products.View`. A Representative can still pick products from the lookup
   * (`/products/lookup`, id + name only), so calling getById to prefill the
   * price would 403 for them — we gate the prefill on this flag instead.
   */
  private readonly canReadProductDetails = computed(() =>
    this.auth.hasPermission(PERMISSIONS.productsView),
  );

  /** Set when the route carries an `:id` — switches the form to edit mode. */
  protected readonly editId = signal<number | null>(null);
  protected readonly isEdit = computed(() => this.editId() !== null);
  /** True while the existing invoice is being fetched for edit prefill. */
  protected readonly loadingInvoice = signal(false);

  protected readonly mode = signal<InvoiceMode>('warehouse');
  protected readonly isManual = computed(() => this.mode() === 'manual');

  /** Only an admin picks the invoice owner; a representative's is always their own. */
  protected readonly canPickRepresentative = computed(
    () => this.auth.currentUser()?.role !== 'Representative',
  );
  /** Includes "الإدارة" (id 0). */
  protected readonly representativeOptions = signal<SearchableSelectOption[]>([]);

  // ── data ──
  protected readonly suppliers  = signal<LookupItem[]>([]);
  protected readonly warehouses = signal<LookupItem[]>([]);
  protected readonly products   = signal<LookupItem[]>([]);
  protected readonly treasuries = signal<LookupItem[]>([]);
  protected readonly loadingRefs = signal(false);

  // Lookups are already active-only + role-scoped server-side.
  protected readonly activeWarehouses = computed(() => this.warehouses());
  protected readonly activeProducts = computed(() => this.products());
  protected readonly activeTreasuries = computed(() => this.treasuries());

  /** Picker options — searched in-memory by the searchable selects. */
  protected readonly supplierOptions = computed<SearchableSelectOption[]>(() =>
    this.suppliers().map((s) => ({ value: s.id, label: s.name })),
  );
  protected readonly warehouseOptions = computed<SearchableSelectOption[]>(() =>
    this.activeWarehouses().map((w) => ({ value: w.id, label: w.name })),
  );
  protected readonly treasuryOptions = computed<SearchableSelectOption[]>(() =>
    this.activeTreasuries().map((t) => ({ value: t.id, label: t.name })),
  );
  protected readonly productOptions = computed<SearchableSelectOption[]>(() =>
    this.activeProducts().map((p) => ({ value: p.id, label: p.name })),
  );

  // ── submit state ──
  protected readonly savingDraft = signal(false);
  protected readonly savingFinal = signal(false);
  protected readonly serverError = signal<string | null>(null);

  // ── inline "add new product" modal ──
  // Reuses the exact same modal the products page opens for "+ منتج جديد".
  // Tracks which line's picker asked for it so the created product can be
  // selected into that specific row once the modal reports success.
  protected readonly productModalOpen = signal(false);
  private pendingProductLineIndex: number | null = null;

  /** Bumps every time a line input changes — triggers summary recompute. */
  private readonly linesTick = signal(0);

  // ── form ──
  protected readonly form = this.fb.nonNullable.group({
    supplierId:   [0, [Validators.required, Validators.min(1)]],
    warehouseId:  [0, [Validators.required, Validators.min(1)]],
    treasuryId:   [0, [Validators.required, Validators.min(1)]],
    invoiceDate:  [this.todayISO(), [Validators.required]],
    /** Invoice owner: `0` = "الإدارة". Sent only when the user is an admin. */
    representativeId: [0],
    paidAmount:   [0, [Validators.required, Validators.min(0)]],
    notes:        [''],
    autoPostInventory: [true],
    items:        this.fb.array<FormGroup<LineFormShape>>([], Validators.minLength(1)),
  });

  protected get items(): FormArray<FormGroup<LineFormShape>> {
    return this.form.controls.items;
  }

  /**
   * Form-control values exposed as signals so the summary computeds
   * have a real reactive dependency on them. A naive
   * `computed(() => this.grandTotal() - this.form.controls.paidAmount.value)`
   * looks right but fails: signal dependency tracking only sees
   * `grandTotal`, which doesn't change when `paidAmount` changes, so
   * the dependent computed is never re-evaluated. `toSignal` turns the
   * control's `valueChanges` stream into a signal the computeds can
   * subscribe to — and Angular threads it onto the input's actual
   * change event, so OnPush picks up the update on the same tick.
   */
  protected readonly paidAmountSig = toSignal(
    this.form.controls.paidAmount.valueChanges,
    { initialValue: this.form.controls.paidAmount.value },
  );

  // ── computed summary ──
  protected readonly subtotal = computed(() => {
    this.linesTick(); // dependency
    return this.items.controls.reduce((sum, ctrl) => {
      const { quantity, unitPrice } = ctrl.getRawValue();
      return sum + (Number(quantity) || 0) * (Number(unitPrice) || 0);
    }, 0);
  });

  protected readonly discountAmount = computed(() => {
    this.linesTick();
    return this.items.controls.reduce((sum, ctrl) => {
      const { discountAmount } = ctrl.getRawValue();
      return sum + (Number(discountAmount) || 0);
    }, 0);
  });

  protected readonly afterDiscount = computed(() =>
    Math.max(0, this.subtotal() - this.discountAmount()),
  );

  protected readonly grandTotal = this.afterDiscount;

  protected readonly remaining = computed(() =>
    Math.max(0, this.grandTotal() - (Number(this.paidAmountSig()) || 0)),
  );

  protected readonly canSubmit = computed(() =>
    this.form.valid && this.items.length > 0,
  );

  // ─────────── lifecycle ───────────

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('id');
    const id = Number(idParam);
    if (idParam && Number.isFinite(id) && id > 0) {
      this.editId.set(id);
    }

    this.loadingRefs.set(true);
    this.suppliersService.lookup().subscribe({
      next: (s) => this.suppliers.set(s ?? []),
      error: () => this.suppliers.set([]),
    });
    this.warehouseService.lookup().subscribe({
      next: (w) => this.warehouses.set(w ?? []),
      error: () => this.warehouses.set([]),
    });
    this.productsService.lookup().subscribe({
      next: (p) => this.products.set(p ?? []),
      error: () => this.products.set([]),
    });
    if (this.canPickRepresentative()) {
      this.repsService.lookup(true).subscribe({
        next: (reps) =>
          this.representativeOptions.set(reps.map((r) => ({ value: r.id, label: r.name }))),
        error: () => this.representativeOptions.set([]),
      });
    }
    this.treasuryService.lookup().subscribe({
      next: (t) => {
        this.treasuries.set(t ?? []);
        // Create only: pre-select the first treasury so the form is valid
        // without scrolling the select. In edit mode the value comes from
        // the existing invoice and must not be overwritten.
        const first = t[0];
        if (
          !this.isEdit() &&
          first &&
          this.form.controls.treasuryId.value === 0
        ) {
          this.form.controls.treasuryId.setValue(first.id);
        }
        this.loadingRefs.set(false);
      },
      error: () => {
        this.treasuries.set([]);
        this.loadingRefs.set(false);
      },
    });

    // `paidAmount` flows into the summary via the `paidAmountSig` signal at
    // the top of the class — no manual subscription needed. `linesTick` covers the FormArray
    // (which has no signal equivalent) via `onLineFieldChange`.

    if (this.isEdit()) {
      this.loadInvoiceForEdit(this.editId()!);
    } else {
      // Start with one blank row.
      this.addLine();
    }
  }

  /** Fetches the existing invoice and patches the form for edit mode. */
  private loadInvoiceForEdit(id: number): void {
    this.loadingInvoice.set(true);
    this.svc.getById(id).subscribe({
      next: (inv) => {
        // This page only edits regular (warehouse-linked) invoices — a
        // direct invoice's `warehouseId`/items[].productId are `null`, and
        // patching them in here would silently drop every line item and
        // submit a fake warehouse of `0` on save. The invoices list already
        // hides this page's "تعديل" button for direct invoices, but that's
        // UI-only, so guard the data path itself too.
        this.setMode(inv.isDirect ? 'manual' : 'warehouse');

        this.form.patchValue({
          supplierId: inv.supplierId,
          warehouseId: inv.warehouseId ?? 0,
          treasuryId: inv.treasuryId ?? 0,
          invoiceDate: this.isoToDateInput(inv.invoiceDate),
          representativeId: inv.representativeId ?? 0,
          paidAmount: inv.paidAmount ?? 0,
          notes: inv.notes ?? '',
        });

        this.items.clear();
        for (const line of inv.items ?? []) {
          if (!inv.isDirect && line.productId == null) continue;
          this.registerLine(this.createLineGroup(line));
        }
        if (this.items.length === 0) this.addLine();

        this.linesTick.update((v) => v + 1);
        this.loadingInvoice.set(false);
      },
      error: (err: ApiError) => {
        this.loadingInvoice.set(false);
        this.toast.error(err.message || 'تعذّر تحميل بيانات الفاتورة');
        this.router.navigate(['/invoices/list']);
      },
    });
  }

  // ─────────── mode ───────────

  /** Switches between catalogue (warehouse) and free-text (manual) items. */
  protected setMode(mode: InvoiceMode): void {
    if (this.mode() === mode) return;
    this.mode.set(mode);
    const warehouse = this.form.controls.warehouseId;
    warehouse.setValidators(mode === 'manual' ? [] : [Validators.required, Validators.min(1)]);
    warehouse.updateValueAndValidity();
    for (const line of this.items.controls) this.applyLineMode(line);
  }

  /** Requires the picked product or the typed name, per the mode and the line. */
  private applyLineMode(line: FormGroup<LineFormShape>): void {
    const { productId, productName, customName } = line.controls;
    if (this.isManual() || customName.value) {
      productId.clearValidators();
      productName.setValidators([Validators.required, Validators.maxLength(200)]);
    } else {
      productId.setValidators([Validators.required, Validators.min(1)]);
      productName.clearValidators();
    }
    productId.updateValueAndValidity();
    productName.updateValueAndValidity();
  }

  // ─────────── line management ───────────

  protected addLine(): void {
    this.registerLine(this.createLineGroup());
  }

  /** Builds a line group, optionally prefilled from an existing invoice line. */
  private createLineGroup(line?: {
    productId: number | null;
    productName?: string;
    unitPrice: number;
    quantity: number;
    discountAmount: number;
    notes?: string | null;
  }): FormGroup<LineFormShape> {
    return this.fb.group<LineFormShape>({
      productId:      this.fb.nonNullable.control(line?.productId ?? 0),
      productName:    this.fb.nonNullable.control(line?.productName ?? ''),
      customName:     this.fb.nonNullable.control(false),
      unitPrice:      this.fb.nonNullable.control(line?.unitPrice ?? 0, [Validators.required, Validators.min(0)]),
      quantity:       this.fb.nonNullable.control(line?.quantity ?? 1, [Validators.required, Validators.min(MIN_QUANTITY)]),
      // Upper bound (quantity*unitPrice) is enforced per-line in `onLineFieldChange`
      // rather than as a static validator, since it depends on the line's own values.
      discountAmount: this.fb.nonNullable.control(line?.discountAmount ?? 0, [Validators.required, Validators.min(0)]),
      notes:          this.fb.nonNullable.control(line?.notes ?? '', [Validators.maxLength(1000)]),
    });
  }

  /**
   * Appends a line and wires its product picker. The searchable-select is a
   * ControlValueAccessor, so it emits no DOM `change` event — we react to the
   * control's `valueChanges` instead to keep the prefill + summary refresh.
   * `valueChanges` doesn't fire for the initial value, so prefilled edit lines
   * never get their unit price clobbered.
   */
  private registerLine(group: FormGroup<LineFormShape>): void {
    this.applyLineMode(group);
    group.controls.productId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.onProductChange(group));
    this.items.push(group);
    this.linesTick.update((v) => v + 1);
  }

  protected removeLine(idx: number): void {
    if (this.items.length <= 1) return;
    this.items.removeAt(idx);
    this.linesTick.update((v) => v + 1);
  }

  /**
   * Reads the picked product straight from the form control (which
   * `formControlName` already synced). Reading `$event.target.value`
   * here would NOT work — with `[ngValue]` Angular sets each option's
   * DOM value to an encoded string like `"1: 1"`, not the raw id, so
   * `Number(...)` would land on `NaN` and break both the model and the
   * select's display text.
   *
   * Side effect: when the user picks a product, update the unit price to
   * the product's `purchasePrice` so they don't have to retype it every
   * time they select a different product. This ensures that changing from
   * one product to another will update the price.
   */
  private onProductChange(ctrl: FormGroup<LineFormShape>): void {
    const productId = Number(ctrl.controls.productId.value);
    this.linesTick.update((v) => v + 1);
    if (!productId) {
      return;
    }
    // Skip the price prefill for roles without products access (e.g. reps) —
    // the detail endpoint would 403; they enter the unit price manually.
    if (!this.canReadProductDetails()) return;
    // The picker carries only `{id,name}` (lookup) — pull the purchase
    // price from the cached product detail to pre-fill the line.
    this.productsService.getById(productId).subscribe({
      next: (product) => {
        ctrl.controls.unitPrice.setValue(product.purchasePrice ?? 0);
        this.linesTick.update((v) => v + 1);
      },
      error: () => {
        /* leave the unit price for manual entry */
      },
    });
  }

  protected onLineFieldChange(
    idx: number,
    field: 'unitPrice' | 'quantity' | 'discountAmount',
    raw: string,
  ): void {
    const num = Number(raw);
    if (Number.isNaN(num)) return;

    const ctrl = this.items.at(idx);
    ctrl.controls[field].setValue(num);

    // A line's discount can never exceed its own gross (quantity*unitPrice).
    // Re-clamp on every keystroke — including quantity/unitPrice edits — so
    // an existing discount never silently ends up larger than the new gross.
    const { quantity, unitPrice, discountAmount } = ctrl.getRawValue();
    const maxDiscount = (Number(quantity) || 0) * (Number(unitPrice) || 0);
    const clamped = Math.min(Math.max(Number(discountAmount) || 0, 0), maxDiscount);
    if (clamped !== discountAmount) {
      ctrl.controls.discountAmount.setValue(clamped);
    }

    this.linesTick.update((v) => v + 1);
  }

  protected onLineNameChange(idx: number, value: string): void {
    this.items.at(idx).controls.productName.setValue(value);
  }

  /** Warehouse mode: switch a line between a catalogue item and a typed name. */
  protected toggleCustomName(idx: number): void {
    const line = this.items.at(idx);
    const custom = !line.controls.customName.value;
    line.controls.customName.setValue(custom);
    if (custom) line.controls.productId.setValue(0, { emitEvent: false });
    else line.controls.productName.setValue('');
    this.applyLineMode(line);
    this.linesTick.update((v) => v + 1);
  }

  protected readonly hasCustomLine = computed(() => {
    this.linesTick();
    return !this.isManual() && this.items.controls.some((l) => l.controls.customName.value);
  });

  protected onLineNotesChange(idx: number, value: string): void {
    this.items.at(idx).controls.notes.setValue(value);
  }

  protected lineTotal(idx: number): number {
    const ctrl = this.items.at(idx);
    const { quantity, unitPrice, discountAmount } = ctrl.getRawValue();
    const gross = (Number(quantity) || 0) * (Number(unitPrice) || 0);
    return Math.max(0, gross - (Number(discountAmount) || 0));
  }

  // ─────────── inline "add new product" ───────────

  /** Opens the shared product-creation modal from a line's product picker. */
  protected openProductModal(idx: number): void {
    this.pendingProductLineIndex = idx;
    this.productModalOpen.set(true);
  }

  protected closeProductModal(): void {
    this.productModalOpen.set(false);
    this.pendingProductLineIndex = null;
  }

  /**
   * The modal reports the newly created product — push it into the lookup
   * list so the picker's options include it, then select it on the line
   * that requested the create.
   */
  protected onProductCreated(product: Product): void {
    this.productModalOpen.set(false);
    this.products.update((list) => [...list, { id: product.id, name: product.name }]);

    const idx = this.pendingProductLineIndex;
    this.pendingProductLineIndex = null;
    if (idx === null) return;

    const line = this.items.at(idx);
    if (!line) return;
    line.controls.productId.setValue(product.id);
    if (this.canReadProductDetails()) {
      line.controls.unitPrice.setValue(product.purchasePrice ?? 0);
    }
    this.linesTick.update((v) => v + 1);
  }

  // ─────────── submit ───────────

  protected saveDraft(): void {
    this.submit(true);
  }

  protected saveAndConfirm(): void {
    this.submit(false);
  }

  private submit(asDraft: boolean): void {
    if (this.savingDraft() || this.savingFinal()) return;
    if (!this.canSubmit()) {
      this.form.markAllAsTouched();
      this.toast.warning('أكمل بيانات الفاتورة الناقصة');
      return;
    }

    const raw = this.form.getRawValue();
    const invoiceDate = this.toIso(raw.invoiceDate);

    this.serverError.set(null);
    if (asDraft) this.savingDraft.set(true);
    else this.savingFinal.set(true);

    const editId = this.editId();
    const request$ = this.isManual()
      ? this.directRequest(editId, invoiceDate)
      : this.warehouseRequest(editId, invoiceDate, asDraft);

    request$.subscribe({
      next: (res: PurchaseInvoice) => {
        this.savingDraft.set(false);
        this.savingFinal.set(false);
        this.toast.success(
          editId
            ? `تم تعديل الفاتورة ${res.invoiceNumber}`
            : asDraft
              ? `تم حفظ المسودة ${res.invoiceNumber}`
              : `تم إنشاء الفاتورة ${res.invoiceNumber}`,
        );
        this.router.navigate(
          editId ? ['/invoices', editId] : ['/invoices/list'],
        );
      },
      error: (err: ApiError) => {
        this.savingDraft.set(false);
        this.savingFinal.set(false);
        this.serverError.set(err.message || 'تعذّر حفظ الفاتورة');
      },
    });
  }

  private warehouseRequest(
    editId: number | null,
    invoiceDate: string,
    asDraft: boolean,
  ): Observable<PurchaseInvoice> {
    const raw = this.form.getRawValue();
    const payload: CreatePurchaseInvoicePayload = {
      supplierId:        Number(raw.supplierId),
      warehouseId:       Number(raw.warehouseId),
      invoiceDate,
      representativeId:  this.representativePayload(),
      paidAmount:        Number(raw.paidAmount) || 0,
      treasuryId:        Number(raw.treasuryId) || null,
      isDraft:           asDraft,
      autoPostInventory: !!raw.autoPostInventory,
      notes:             (raw.notes ?? '').trim(),
      items: raw.items.map((line) => ({
        ...(line.customName
          ? { productId: 0, productName: line.productName.trim() }
          : { productId: Number(line.productId) }),
        quantity:       Number(line.quantity) || 0,
        unitPrice:      Number(line.unitPrice) || 0,
        discountAmount: Number(line.discountAmount) || 0,
        notes:          (line.notes ?? '').trim() || undefined,
      })),
    };
    return editId
      ? this.svc.update(editId, payload as UpdatePurchaseInvoicePayload)
      : this.svc.create(payload);
  }

  /** Free-text items, no warehouse — the server's always-final direct invoice. */
  private directRequest(
    editId: number | null,
    invoiceDate: string,
  ): Observable<PurchaseInvoice> {
    const raw = this.form.getRawValue();
    const payload: CreateDirectPurchaseInvoicePayload = {
      supplierId:     Number(raw.supplierId),
      invoiceDate,
      representativeId: this.representativePayload(),
      paidAmount:     Number(raw.paidAmount) || 0,
      treasuryId:     Number(raw.treasuryId) || null,
      notes:          (raw.notes ?? '').trim() || null,
      items: raw.items.map((line) => ({
        productName:    line.productName.trim(),
        quantity:       Number(line.quantity) || 0,
        unitPrice:      Number(line.unitPrice) || 0,
        discountAmount: Number(line.discountAmount) || 0,
        notes:          (line.notes ?? '').trim() || null,
      })),
    };
    return editId
      ? this.svc.updateDirect(editId, payload)
      : this.svc.createDirect(payload);
  }

  // ─────────── helpers ───────────

  /** Admin: the picked owner (`0` = "الإدارة"). A representative never sends it. */
  private representativePayload(): number | undefined {
    if (!this.canPickRepresentative()) return undefined;
    return Number(this.form.controls.representativeId.value) || 0;
  }

  private todayISO(): string {
    return new Date().toISOString().slice(0, 10);
  }

  /** Converts a `YYYY-MM-DD` value to a midday-UTC ISO string. */
  private toIso(value: string): string {
    if (!value) return new Date().toISOString();
    const d = new Date(`${value}T12:00:00`);
    return Number.isNaN(d.getTime())
      ? new Date().toISOString()
      : d.toISOString();
  }

  /** Converts an API ISO datetime to the `YYYY-MM-DD` a date input expects. */
  private isoToDateInput(iso: string | null | undefined): string {
    if (!iso) return this.todayISO();
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? this.todayISO()
      : d.toISOString().slice(0, 10);
  }
}
