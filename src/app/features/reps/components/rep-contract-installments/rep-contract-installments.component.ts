import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';

import { ContractsService } from '../../../contracts/services/contracts.service';
import { ContractInstallmentRow } from '../../../customers/models/client-statement.model';
import { InstallmentScheduleTableComponent } from '../../../customers/components/installment-schedule-table/installment-schedule-table.component';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';

/**
 * Read-only installment schedule of one contract, loaded on demand from
 * `GET /dashboard/contracts/{id}/details` — expanded under a rep-statement row.
 * No payment actions: the statement is a reporting view.
 */
@Component({
  selector: 'app-rep-contract-installments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InstallmentScheduleTableComponent],
  template: `
    @if (loading()) {
      <div class="rci-state">
        <span class="spinner-border spinner-border-sm" aria-hidden="true"></span> جاري تحميل الأقساط...
      </div>
    } @else if (error()) {
      <div class="rci-state rci-error">{{ error() }}</div>
    } @else if (installments().length) {
      <app-installment-schedule-table [installments]="installments()" [payments]="[]" />
    } @else {
      <div class="rci-state">لا توجد أقساط لهذا العقد.</div>
    }
  `,
  styles: [
    `
      :host { display: block; padding: 8px 0; }
      .rci-state { padding: 10px; font-size: 12px; color: var(--txt3); text-align: center; }
      .rci-error { color: var(--re); }
    `,
  ],
})
export class RepContractInstallmentsComponent {
  readonly contractId = input.required<number>();

  private readonly contracts = inject(ContractsService);

  protected readonly installments = signal<ContractInstallmentRow[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.contractId();
      untracked(() => this.load(id));
    });
  }

  private load(id: number): void {
    this.loading.set(true);
    this.error.set(null);
    this.contracts.getDetails(id).subscribe({
      next: (d) => {
        this.installments.set(d?.installments ?? []);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        this.error.set(apiErrorToMessage(err, 'تعذّر تحميل أقساط العقد'));
      },
    });
  }
}
