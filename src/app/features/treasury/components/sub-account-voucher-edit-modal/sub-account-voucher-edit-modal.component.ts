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
import { ApiError } from '../../../../core/models/api-response.model';
import { LookupItem } from '../../../../core/models/lookup.model';
import { ToastService } from '../../../../core/services/toast.service';

import { VoucherType } from '../../../vouchers/enums/voucher.enums';
import { VOUCHER_TYPE_OPTIONS } from '../../../vouchers/constants/voucher-labels';
import { TreasuryService } from '../../services/treasury.service';
import { SubAccountsService } from '../../services/sub-accounts.service';
import {
  SubAccountVoucher,
  UpdateSubAccountVoucherPayload,
} from '../../models/sub-account.model';
import { TreasuryLookupItem } from '../../models/treasury-lookup.model';
import { TreasuryLabelPipe } from '../../../../shared/pipes/treasury-label.pipe';

/**
 * Single edit dialog for a sub-account voucher, shared by the per-account
 * statement and the all-vouchers log. Besides amount / date / treasury /
 * notes it lets the user flip the voucher between receipt (قبض) and payment
 * (صرف): `type` is sent only when changed, and the server then reverses the
 * effect on the sub-account and treasury balances and re-prefixes the
 * voucher number (`SA-RCP` ↔ `SA-PAY`).
 *
 * Transfer-leg vouchers (`treasuryId = null`) can't be edited — hosts hide
 * the edit action for them.
 *
 *   <app-sub-account-voucher-edit-modal
 *     [open]="editOpen()"
 *     [voucher]="editTarget()"
 *     (closed)="editOpen.set(false)"
 *     (saved)="onVoucherEdited($event)" />
 */
@Component({
  selector: 'app-sub-account-voucher-edit-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ModalComponent, FormErrorComponent, TreasuryLabelPipe],
  templateUrl: './sub-account-voucher-edit-modal.component.html',
  styleUrl: './sub-account-voucher-edit-modal.component.scss',
})
export class SubAccountVoucherEditModalComponent {
  // ── inputs / outputs ──
  readonly open = input.required<boolean>();
  readonly voucher = input<SubAccountVoucher | null>(null);

  readonly closed = output<void>();
  readonly saved = output<SubAccountVoucher>();

  // ── deps ──
  private readonly fb = inject(FormBuilder);
  private readonly service = inject(SubAccountsService);
  private readonly treasuryService = inject(TreasuryService);
  private readonly toast = inject(ToastService);

  // ── state ──
  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly treasuries = signal<TreasuryLookupItem[]>([]);

  protected readonly typeOptions = VOUCHER_TYPE_OPTIONS;
  protected readonly VoucherType = VoucherType;

  protected readonly form = this.fb.nonNullable.group({
    type: [VoucherType.Receipt as VoucherType, Validators.required],
    amount: [0, [Validators.required, Validators.min(0.01)]],
    date: ['', Validators.required],
    treasuryId: [null as number | null, Validators.required],
    notes: [''],
  });

  /** Mirrors the type control so the template can react to it (OnPush). */
  protected readonly draftType = signal<VoucherType>(VoucherType.Receipt);

  protected readonly typeChanged = computed(() => {
    const v = this.voucher();
    return !!v && v.type !== this.draftType();
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const v = this.voucher();
      untracked(() => {
        this.serverError.set(null);
        this.submitting.set(false);
        if (v) this.resetForm(v);
        if (this.treasuries().length === 0) this.loadTreasuries();
      });
    });
  }

  // ─────────── template handlers ───────────

  protected selectType(type: VoucherType): void {
    if (this.submitting()) return;
    this.form.controls.type.setValue(type);
    this.draftType.set(type);
  }

  protected isInvalid(field: keyof typeof this.form.controls): boolean {
    const ctrl = this.form.controls[field];
    return ctrl.invalid && (ctrl.dirty || ctrl.touched);
  }

  protected close(): void {
    if (this.submitting()) return;
    this.closed.emit();
  }

  protected submit(): void {
    const target = this.voucher();
    if (!target || this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();
    const payload: UpdateSubAccountVoucherPayload = {
      treasuryId: raw.treasuryId!,
      amount: Number(raw.amount),
      date: raw.date,
      notes: raw.notes.trim(),
      ...(raw.type !== target.type ? { type: raw.type } : {}),
    };

    this.serverError.set(null);
    this.submitting.set(true);
    this.service.updateVoucher(target.id, payload).subscribe({
      next: (res) => {
        this.submitting.set(false);
        const updated: SubAccountVoucher = res ?? { ...target, ...payload, type: raw.type };
        this.toast.success(
          payload.type && updated.voucherNumber !== target.voucherNumber
            ? `تم تعديل السند — رقمه الجديد ${updated.voucherNumber}`
            : 'تم تعديل السند بنجاح',
        );
        this.saved.emit(updated);
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        this.serverError.set(err?.message || 'فشل تعديل السند');
      },
    });
  }

  // ─────────── internals ───────────

  private resetForm(v: SubAccountVoucher): void {
    this.form.reset({
      type: v.type,
      amount: v.amount,
      date: v.date.split('T')[0],
      treasuryId: v.treasuryId,
      notes: v.notes ?? '',
    });
    this.draftType.set(v.type);
  }

  private loadTreasuries(): void {
    this.treasuryService.lookup().subscribe({
      next: (list) => this.treasuries.set(list),
      error: () => this.treasuries.set([]),
    });
  }
}
