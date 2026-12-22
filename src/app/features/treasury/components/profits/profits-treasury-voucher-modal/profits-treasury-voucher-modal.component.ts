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

import { ModalComponent } from '../../../../../shared/components/modal/modal.component';
import { FormErrorComponent } from '../../../../../shared/components/form-error/form-error.component';
import {
  SearchableSelectComponent,
  SearchableSelectOption,
} from '../../../../../shared/components/searchable-select/searchable-select.component';
import { AmountArPipe } from '../../../../../shared/pipes/amount-ar.pipe';
import { ApiError } from '../../../../../core/models/api-response.model';
import { ToastService } from '../../../../../core/services/toast.service';
import { resolveApiMessage } from '../../../../../core/constants/api-messages.const';
import { todayIsoDate } from '../../../../../shared/utils/date-iso.util';
import { VouchersService } from '../../../../vouchers/services/vouchers.service';
import { RelatedPartyTypeCode, VoucherTypeCode } from '../../../../vouchers/enums/voucher.enums';
import { TreasuryService } from '../../../services/treasury.service';
import { TreasuryLookupItem } from '../../../models/treasury-lookup.model';
import { TreasuryType } from '../../../enums/treasury-type.enum';
import { toTreasuryOption } from '../../../utils/treasury-lookup.util';

export type ProfitsTreasuryDirection = 'Receipt' | 'Payment';

const PROFIT_TYPES: ReadonlySet<string> = new Set([
  TreasuryType.Profits,
  TreasuryType.CompanyProfits,
  TreasuryType.SubRepresentativeProfits,
]);

/**
 * Manual deposit / withdrawal on the profits treasury — a voucher on the
 * profits treasury paired with a regular cash treasury. Affects the company's
 * unsettled share only; a withdrawal is capped by `available`.
 *
 *   <app-profits-treasury-voucher-modal
 *     [direction]="voucherDirection()"
 *     [available]="t.companyPendingShare"
 *     (closed)="voucherDirection.set(null)" />
 */
@Component({
  selector: 'app-profits-treasury-voucher-modal',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    ModalComponent,
    FormErrorComponent,
    SearchableSelectComponent,
    AmountArPipe,
  ],
  templateUrl: './profits-treasury-voucher-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfitsTreasuryVoucherModalComponent {
  /** `null` keeps the modal closed. */
  readonly direction = input<ProfitsTreasuryDirection | null>(null);
  /** Company's unsettled share — the withdrawal ceiling. */
  readonly available = input(0);

  readonly closed = output<void>();

  private readonly fb = inject(FormBuilder);
  private readonly treasuryService = inject(TreasuryService);
  private readonly vouchers = inject(VouchersService);
  private readonly toast = inject(ToastService);

  protected readonly submitting = signal(false);
  protected readonly loadingTreasuries = signal(false);
  protected readonly serverError = signal<string | null>(null);
  private readonly treasuries = signal<TreasuryLookupItem[]>([]);

  protected readonly profitsTreasury = computed(
    () => this.treasuries().find((t) => t.type === TreasuryType.Profits) ?? null,
  );
  protected readonly cashOptions = computed<SearchableSelectOption[]>(() =>
    this.treasuries()
      .filter((t) => t.allowsManualOperations && !PROFIT_TYPES.has(t.type))
      .map(toTreasuryOption),
  );

  protected readonly isWithdrawal = computed(() => this.direction() === 'Payment');
  protected readonly title = computed(() =>
    this.isWithdrawal() ? 'سحب من خزنة الأرباح' : 'إيداع في خزنة الأرباح',
  );

  protected readonly form = this.fb.nonNullable.group({
    amount: [0, [Validators.required, Validators.min(0.01)]],
    cashTreasuryId: [0, [Validators.required, Validators.min(1)]],
    date: [''],
    notes: [''],
  });

  constructor() {
    effect(
      () => {
        if (!this.direction()) return;
        untracked(() => this.reset());
      },
      { allowSignalWrites: true },
    );
  }

  protected exceedsAvailable(): boolean {
    return this.isWithdrawal() && Number(this.form.controls.amount.value) > this.available();
  }

  protected onSubmit(): void {
    const direction = this.direction();
    const profits = this.profitsTreasury();
    if (!direction || this.submitting()) return;

    if (this.form.invalid || this.exceedsAvailable()) {
      this.form.markAllAsTouched();
      return;
    }
    if (!profits) {
      this.serverError.set('تعذّر العثور على خزنة الأرباح');
      return;
    }

    const raw = this.form.getRawValue();
    this.serverError.set(null);
    this.submitting.set(true);

    this.vouchers
      .create({
        type: direction === 'Payment' ? VoucherTypeCode.Payment : VoucherTypeCode.Receipt,
        amount: Number(raw.amount),
        treasuryId: profits.id,
        cashTreasuryId: Number(raw.cashTreasuryId),
        date: raw.date || todayIsoDate(),
        relatedPartyType: RelatedPartyTypeCode.Other,
        relatedPartyId: null,
        notes: raw.notes.trim(),
      })
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.toast.success(
            direction === 'Payment' ? 'تم السحب من خزنة الأرباح' : 'تم الإيداع في خزنة الأرباح',
          );
          this.closed.emit();
        },
        error: (err: ApiError) => {
          this.submitting.set(false);
          this.serverError.set(resolveApiMessage(err.message, 'تعذّر حفظ العملية، حاول مرة أخرى'));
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

  private reset(): void {
    this.serverError.set(null);
    this.submitting.set(false);
    this.form.reset({
      amount: 0,
      cashTreasuryId: 0,
      date: todayIsoDate(),
      notes: '',
    });
    if (this.treasuries().length) return;
    this.loadingTreasuries.set(true);
    this.treasuryService.lookupWithProfits().subscribe({
      next: (list) => {
        this.treasuries.set(list ?? []);
        this.loadingTreasuries.set(false);
      },
      error: () => {
        this.treasuries.set([]);
        this.loadingTreasuries.set(false);
        this.serverError.set('تعذّر تحميل الخزائن');
      },
    });
  }
}
