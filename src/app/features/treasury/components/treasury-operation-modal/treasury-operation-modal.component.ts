import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  computed,
  signal,
  untracked,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { FormErrorComponent } from '../../../../shared/components/form-error/form-error.component';
import {
  SearchableSelectComponent,
  SearchableSelectOption,
} from '../../../../shared/components/searchable-select/searchable-select.component';
import { ApiError } from '../../../../core/models/api-response.model';
import { ToastService } from '../../../../core/services/toast.service';
import { resolveApiMessage } from '../../../../core/constants/api-messages.const';

import { TreasuryOperation } from '../../models/treasury.model';
import { TreasuryService } from '../../services/treasury.service';
import { operationMutationError } from '../../constants/operation-party-labels';
import { cairoIsoDate } from '../../../../shared/utils/date-iso.util';
import { toTreasuryOption } from '../../utils/treasury-lookup.util';
import { TreasuryLookupItem } from '../../models/treasury-lookup.model';

const PROFITS_TREASURY_ADJUSTMENT = 'ProfitsTreasuryAdjustment';

/**
 * Edits a treasury operation's amount, date, notes and treasury. The party is
 * fixed. A changed date moves the row to its place, so the host refetches.
 *
 *   <app-treasury-operation-modal
 *     [operation]="editingOperation()"
 *     (closed)="closeEditOperation()"
 *     (saved)="onOperationSaved()"
 *     (gone)="onOperationGone()" />
 *
 * `gone` fires on 404 so the host can refetch a stale list.
 */
@Component({
  selector: 'app-treasury-operation-modal',
  standalone: true,
  imports: [ReactiveFormsModule, ModalComponent, FormErrorComponent, SearchableSelectComponent],
  templateUrl: './treasury-operation-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TreasuryOperationModalComponent {
  /** Operation being edited; `null` keeps the modal closed. */
  readonly operation = input<TreasuryOperation | null>(null);

  readonly closed = output<void>();
  readonly saved = output<void>();
  readonly gone = output<void>();

  private readonly fb = inject(FormBuilder);
  private readonly service = inject(TreasuryService);
  private readonly toast = inject(ToastService);

  protected readonly submitting = signal(false);
  private readonly treasuries = signal<TreasuryLookupItem[]>([]);
  protected readonly treasuryOptions = computed<SearchableSelectOption[]>(() =>
    this.treasuries().map(toTreasuryOption),
  );
  protected readonly serverError = signal<string | null>(null);
  /**
   * The profits-treasury leg of a manual profits voucher can't move to another
   * treasury (server rejects it) — only its cash leg can.
   */
  protected readonly treasuryLocked = computed(() => {
    const op = this.operation();
    return (
      op?.referenceType === PROFITS_TREASURY_ADJUSTMENT &&
      !this.treasuries().some((t) => t.id === op.treasuryId)
    );
  });

  protected readonly form = this.fb.nonNullable.group({
    amount: [0, [Validators.required, Validators.min(0.01)]],
    date: [''],
    notes: [''],
    treasuryId: [0],
  });

  constructor() {
    this.service.lookup().subscribe({
      next: (list) => this.treasuries.set(list ?? []),
      error: () => this.treasuries.set([]),
    });

    effect(
      () => {
        const op = this.operation();
        if (!op) return;
        untracked(() => {
          this.serverError.set(null);
          this.submitting.set(false);
          this.form.reset({
            amount: op.amount,
            // Cairo calendar day of the original operation — never today.
            date: cairoIsoDate(op.date),
            notes: op.description ?? '',
            treasuryId: op.treasuryId,
          });
        });
      },
      { allowSignalWrites: true },
    );
  }

  protected onSubmit(): void {
    const op = this.operation();
    if (!op || this.submitting()) return;

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const raw = this.form.getRawValue();
    const notes = raw.notes.trim();

    this.serverError.set(null);
    this.submitting.set(true);

    this.service
      .updateOperation(op.id, {
        amount: Number(raw.amount),
        date: raw.date || null,
        notes: notes || null,
        treasuryId: !this.treasuryLocked() &&
          Number(raw.treasuryId) && Number(raw.treasuryId) !== op.treasuryId
          ? Number(raw.treasuryId)
          : null,
      })
      .subscribe({
        next: (res) => {
          this.submitting.set(false);
          this.toast.success(resolveApiMessage(res.message, 'تم تعديل العملية بنجاح'));
          this.saved.emit();
        },
        error: (err: ApiError) => {
          this.submitting.set(false);
          const message = operationMutationError(err);
          if (err.status === 404) {
            this.toast.error(message);
            this.gone.emit();
            return;
          }
          this.serverError.set(message);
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
}
