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
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { FormErrorComponent } from '../../../../shared/components/form-error/form-error.component';
import { ToastService } from '../../../../core/services/toast.service';
import { AuthService } from '../../../../core/services/auth.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';
import { LookupItem } from '../../../../core/models/lookup.model';

import { VouchersService } from '../../services/vouchers.service';
import {
  CreateVoucherPayload,
  UpdateVoucherPayload,
  VoucherDto,
  VoucherParty,
} from '../../models/voucher.model';
import {
  ReferenceType,
  RelatedPartyTypeCode,
  VoucherType,
  VoucherTypeCode,
} from '../../enums/voucher.enums';
import {
  REP_HIDDEN_PARTY_TYPES,
  RELATED_PARTY_TYPE_CODE_OPTIONS,
  VOUCHER_TYPE_CODE_OPTIONS,
  toPartyTypeCode,
} from '../../constants/voucher-labels';
import { VoucherPartyPickerComponent } from '../voucher-party-picker/voucher-party-picker.component';

import { TreasuryService } from '../../../treasury/services/treasury.service';
import { CapitalClassificationsService } from '../../../treasury/services/capital-classifications.service';
import { TreasuryLookupItem } from '../../../treasury/models/treasury-lookup.model';
import { TreasuryLabelPipe } from '../../../../shared/pipes/treasury-label.pipe';

/**
 * Create / edit voucher modal.
 *
 * - **Create** (`voucher` = null): `POST /dashboard/vouchers`. The counterparty
 *   comes from one server-side autocomplete; picking a hit fills both
 *   `relatedPartyType` and `relatedPartyId`.
 * - **Edit** (`voucher` set): `PUT /dashboard/vouchers/{id}`. Only manual
 *   vouchers (`referenceType = "Other"`) may change their counterparty;
 *   every other kind is limited to amount, date, treasury and notes.
 */
@Component({
  selector: 'app-voucher-form-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ModalComponent, FormErrorComponent, VoucherPartyPickerComponent, TreasuryLabelPipe],
  templateUrl: './voucher-form-modal.component.html',
})
export class VoucherFormModalComponent {
  readonly open = input.required<boolean>();
  /** Voucher to edit; `null` opens the modal in create mode. */
  readonly voucher = input<VoucherDto | null>(null);

  readonly closed = output<void>();
  readonly saved = output<VoucherDto>();

  private readonly fb = inject(FormBuilder);
  private readonly svc = inject(VouchersService);
  private readonly treasuryService = inject(TreasuryService);
  private readonly classificationsService = inject(CapitalClassificationsService);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);

  protected readonly PartyType = RelatedPartyTypeCode;
  protected readonly typeOptions = VOUCHER_TYPE_CODE_OPTIONS;

  private readonly isRep = computed(() => this.auth.hasRole('Representative'));

  protected readonly partyTypeOptions = computed(() =>
    this.isRep()
      ? RELATED_PARTY_TYPE_CODE_OPTIONS.filter((o) => !REP_HIDDEN_PARTY_TYPES.has(o.value))
      : RELATED_PARTY_TYPE_CODE_OPTIONS,
  );

  protected readonly isEdit = computed(() => !!this.voucher());
  /** Non-manual vouchers keep their counterparty — the server owns that link. */
  protected readonly partyLocked = computed(() => {
    const v = this.voucher();
    return !!v && v.referenceType !== ReferenceType.Other;
  });

  protected readonly submitting = signal(false);
  protected readonly loadingDetail = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly treasuries = signal<TreasuryLookupItem[]>([]);
  protected readonly classifications = signal<LookupItem[]>([]);

  /** Mirrors `relatedPartyType` so the picker / classification select react to it. */
  protected readonly partyType = signal<RelatedPartyTypeCode | null>(null);
  protected readonly selectedParty = signal<VoucherParty | null>(null);

  protected readonly needsParty = computed(() => this.partyType() !== RelatedPartyTypeCode.Other);
  protected readonly showClassification = computed(
    () => !this.isRep() && !this.isEdit() && this.partyType() === RelatedPartyTypeCode.Shareholder,
  );

  protected readonly form = this.fb.group({
    type: this.fb.nonNullable.control<VoucherTypeCode>(VoucherTypeCode.Receipt, Validators.required),
    amount: this.fb.control<number | null>(null, [Validators.required, Validators.min(0.01)]),
    treasuryId: this.fb.control<number | null>(null, Validators.required),
    date: this.fb.nonNullable.control(todayISO(), Validators.required),
    relatedPartyType: this.fb.control<RelatedPartyTypeCode | null>(null),
    relatedPartyId: this.fb.control<number | null>(null),
    capitalClassificationId: this.fb.control<number | null>(null),
    notes: this.fb.nonNullable.control(''),
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const voucher = this.voucher();
      untracked(() => this.reset(voucher));
    });
  }

  // ─────────────── template handlers ───────────────

  protected onPartyTypeChange(raw: string): void {
    const type = raw === '' ? null : (Number(raw) as RelatedPartyTypeCode);
    this.setPartyType(type);
    // A previously picked party of another kind no longer matches.
    if (this.selectedParty()?.type !== type) this.onPartyPicked(null, false);
  }

  protected onPartyPicked(party: VoucherParty | null, adoptType = true): void {
    this.selectedParty.set(party);
    this.form.controls.relatedPartyId.setValue(party?.id ?? null);
    this.form.controls.relatedPartyId.markAsTouched();
    if (party && adoptType) this.setPartyType(party.type);
  }

  protected onSubmit(): void {
    if (this.submitting() || this.loadingDetail()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.serverError.set(null);
    this.submitting.set(true);

    const target = this.voucher();
    const request$ = target
      ? this.svc.update(target.id, this.toUpdatePayload())
      : this.svc.create(this.toCreatePayload());

    request$.subscribe({
      next: (voucher) => {
        this.submitting.set(false);
        this.toast.success(
          target ? `تم تعديل السند ${target.voucherNumber}` : `تم إنشاء السند ${voucher.voucherNumber}`,
        );
        this.saved.emit(voucher);
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        this.serverError.set(apiErrorToMessage(err, target ? 'تعذّر تعديل السند' : 'تعذّر إنشاء السند'));
      },
    });
  }

  protected close(): void {
    if (this.submitting()) return;
    this.closed.emit();
  }

  protected isInvalid(field: keyof typeof this.form.controls): boolean {
    const ctrl = this.form.controls[field];
    return ctrl.invalid && (ctrl.dirty || ctrl.touched);
  }

  // ─────────────── internals ───────────────

  private reset(voucher: VoucherDto | null): void {
    this.serverError.set(null);
    this.submitting.set(false);
    this.loadTreasuries();

    if (!voucher) {
      this.form.reset({
        type: VoucherTypeCode.Receipt,
        amount: null,
        treasuryId: null,
        date: todayISO(),
        relatedPartyType: null,
        relatedPartyId: null,
        capitalClassificationId: null,
        notes: '',
      });
      this.form.controls.type.enable();
      this.setPartyType(null);
      this.selectedParty.set(null);
      this.loadClassifications();
      return;
    }

    const partyType = toPartyTypeCode(voucher.partyType);
    this.form.reset({
      type: voucher.type === VoucherType.Payment ? VoucherTypeCode.Payment : VoucherTypeCode.Receipt,
      amount: voucher.amount,
      treasuryId: null,
      date: voucher.date.slice(0, 10),
      relatedPartyType: partyType,
      relatedPartyId: voucher.partyId,
      capitalClassificationId: null,
      notes: voucher.notes ?? '',
    });
    // The voucher kind is fixed once posted.
    this.form.controls.type.disable();
    this.setPartyType(partyType);
    this.selectedParty.set(
      partyType && voucher.partyId
        ? {
            type: partyType,
            typeAr: voucher.partyTypeAr ?? '',
            id: voucher.partyId,
            name: voucher.partyName ?? '',
            phone: null,
          }
        : null,
    );

    // The list row carries the treasury name only — the detail has its id.
    this.loadingDetail.set(true);
    this.svc.getById(voucher.id).subscribe({
      next: (detail) => {
        this.form.controls.treasuryId.setValue(detail.treasuryId);
        this.loadingDetail.set(false);
      },
      error: (err: ApiError) => {
        this.loadingDetail.set(false);
        this.serverError.set(apiErrorToMessage(err, 'تعذّر تحميل بيانات السند'));
      },
    });
  }

  /** Keeps the party-type control, its signal mirror and the id validators in step. */
  private setPartyType(type: RelatedPartyTypeCode | null): void {
    this.partyType.set(type);
    const { relatedPartyType, relatedPartyId, capitalClassificationId } = this.form.controls;
    relatedPartyType.setValue(type);

    const lockParty = this.partyLocked();
    relatedPartyType.setValidators(lockParty ? null : Validators.required);
    relatedPartyId.setValidators(
      lockParty || type === RelatedPartyTypeCode.Other ? null : Validators.required,
    );
    if (type === RelatedPartyTypeCode.Other) relatedPartyId.setValue(null);
    if (type !== RelatedPartyTypeCode.Shareholder) capitalClassificationId.setValue(null);

    relatedPartyType.updateValueAndValidity();
    relatedPartyId.updateValueAndValidity();
  }

  private loadTreasuries(): void {
    if (this.treasuries().length) return;
    this.treasuryService.lookup().subscribe({
      next: (list) => this.treasuries.set(list ?? []),
      error: () => this.treasuries.set([]),
    });
  }

  private loadClassifications(): void {
    if (this.isRep() || this.classifications().length) return;
    this.classificationsService.listAll().subscribe({
      next: (list) => this.classifications.set(list.map((c) => ({ id: c.id, name: c.name }))),
      error: () => this.classifications.set([]),
    });
  }

  private toCreatePayload(): CreateVoucherPayload {
    const raw = this.form.getRawValue();
    const partyType = raw.relatedPartyType as RelatedPartyTypeCode;
    const isShareholder = partyType === RelatedPartyTypeCode.Shareholder;
    return {
      type: raw.type,
      amount: Number(raw.amount),
      treasuryId: Number(raw.treasuryId),
      date: raw.date,
      relatedPartyType: partyType,
      relatedPartyId: partyType === RelatedPartyTypeCode.Other ? null : raw.relatedPartyId,
      notes: raw.notes.trim(),
      ...(isShareholder && raw.capitalClassificationId
        ? { capitalClassificationId: Number(raw.capitalClassificationId) }
        : {}),
    };
  }

  private toUpdatePayload(): UpdateVoucherPayload {
    const raw = this.form.getRawValue();
    const partyType = raw.relatedPartyType;
    return {
      amount: Number(raw.amount),
      treasuryId: Number(raw.treasuryId),
      date: raw.date,
      relatedPartyType: partyType,
      relatedPartyId: partyType === RelatedPartyTypeCode.Other ? null : raw.relatedPartyId,
      notes: raw.notes.trim(),
    };
  }
}

/** Local calendar date — `toISOString()` would shift to UTC and may report yesterday. */
function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
