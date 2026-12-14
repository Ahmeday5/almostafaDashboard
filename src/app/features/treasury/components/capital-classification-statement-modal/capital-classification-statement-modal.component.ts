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
import { firstValueFrom, map } from 'rxjs';

import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { BadgeComponent } from '../../../../shared/components/badge/badge.component';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import { DateArPipe } from '../../../../shared/pipes/date-ar.pipe';
import { WhatsappShareButtonComponent } from '../../../../shared/components/whatsapp-share-button/whatsapp-share-button.component';
import { DatePeriod, describePeriod, withPeriod } from '../../../../shared/utils/period-label.util';
import { ApiError } from '../../../../core/models/api-response.model';
import { PdfExportService } from '../../../../core/services/pdf-export.service';
import { fetchAllPages } from '../../../../core/utils/api-list.util';

import { CapitalClassificationsService } from '../../services/capital-classifications.service';
import {
  CapitalClassification,
  CapitalClassificationStatement,
  CapitalClassificationStatementEntry,
} from '../../models/capital-classification.model';
import {
  buildClassificationStatementReport,
  classificationEntryTypeLabel,
  classificationStatementCaption,
  classificationStatementFileName,
} from '../../constants/classification-statement.util';

const DEFAULT_PAGE_SIZE = 10;

/**
 * Company-wide ledger for one capital classification: every tagged deposit
 * (+) / withdrawal (−) across all shareholders, with a running balance.
 */
@Component({
  selector: 'app-capital-classification-statement-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ModalComponent,
    PaginationComponent,
    BadgeComponent,
    CurrencyArPipe,
    DateArPipe,
    WhatsappShareButtonComponent,
  ],
  templateUrl: './capital-classification-statement-modal.component.html',
})
export class CapitalClassificationStatementModalComponent {
  readonly open = input.required<boolean>();
  readonly classification = input<CapitalClassification | null>(null);
  readonly closed = output<void>();

  private readonly service = inject(CapitalClassificationsService);
  private readonly pdf = inject(PdfExportService);

  protected readonly statement = signal<CapitalClassificationStatement | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly fromDate = signal('');
  protected readonly toDate = signal('');
  protected readonly pageIndex = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  /** Period the displayed totals were computed for (from the request, not the draft inputs). */
  private readonly appliedPeriod = signal<DatePeriod | null>(null);

  protected readonly title = computed(
    () => `كشف حساب تصنيف — ${this.classification()?.name ?? ''}`,
  );
  protected readonly entries = computed(() => this.statement()?.entries?.data ?? []);
  protected readonly count = computed(() => this.statement()?.entries?.count ?? 0);
  protected readonly totalPages = computed(() => this.statement()?.entries?.totalPages ?? 0);
  protected readonly hasDates = computed(() => !!this.fromDate() || !!this.toDate());

  /**
   * Serial of the first row on the shown page — rows are numbered 1, 2, 3…
   * in statement order across pages (taken from the loaded page, so numbers
   * stay right while the next page is still loading).
   */
  protected readonly rowOffset = computed(() => {
    const page = this.statement()?.entries;
    return Math.max(0, ((page?.pageIndex ?? 1) - 1) * (page?.pageSize ?? this.pageSize()));
  });

  protected readonly typeLabel = classificationEntryTypeLabel;
  /** Totals are period-scoped server-side — say so on the net card. */
  protected readonly netBalanceLabel = computed(() =>
    withPeriod('صافي الرصيد', this.appliedPeriod()),
  );

  constructor() {
    effect(
      () => {
        const c = this.classification();
        if (!this.open() || !c) return;
        untracked(() => {
          this.statement.set(null);
          this.fromDate.set('');
          this.toDate.set('');
          this.pageIndex.set(1);
          this.fetch(false);
        });
      },
      { allowSignalWrites: true },
    );
  }

  /** Caption sent with the PDF — reflects the period the shown totals cover. */
  protected readonly whatsappCaption = computed(() => {
    const st = this.statement();
    const c = this.classification();
    if (!st || !c) return '';
    return classificationStatementCaption({
      classificationName: c.name,
      period: describePeriod(this.appliedPeriod()),
      totals: st,
    });
  });

  protected readonly fileName = computed(() =>
    classificationStatementFileName(this.classification()?.name ?? ''),
  );

  /**
   * The full ledger of the applied period (every page, not just the shown
   * one) as a PDF — invoked by the WhatsApp share button on click.
   */
  protected readonly buildStatementPdf = async (): Promise<string> => {
    const st = this.statement();
    const c = this.classification();
    if (!st || !c) throw new Error('No classification statement loaded');
    const period = this.appliedPeriod();

    const entries = await firstValueFrom(
      fetchAllPages<CapitalClassificationStatementEntry>((pageIndex, pageSize) =>
        this.service
          .statement(
            c.id,
            {
              pageIndex,
              pageSize,
              fromDate: period?.fromDate || undefined,
              toDate: period?.toDate || undefined,
            },
            true,
          )
          .pipe(map((res) => res.entries)),
      ),
    );

    return this.pdf.renderReport(
      buildClassificationStatementReport({
        classificationName: c.name,
        period: describePeriod(period),
        totals: st,
        entries,
      }),
    );
  };

  protected isDeposit(e: CapitalClassificationStatementEntry): boolean {
    return (e.signedAmount ?? 0) >= 0;
  }

  protected apply(): void {
    this.pageIndex.set(1);
    this.fetch(true);
  }

  protected clearDates(): void {
    this.fromDate.set('');
    this.toDate.set('');
    this.apply();
  }

  protected onPageChange(page: number): void {
    this.pageIndex.set(page);
    this.fetch(false);
  }

  protected onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.pageIndex.set(1);
    this.fetch(false);
  }

  protected refresh(): void {
    this.fetch(true);
  }

  protected close(): void {
    this.closed.emit();
  }

  private fetch(force: boolean): void {
    const c = this.classification();
    if (!c) return;
    this.loading.set(true);
    this.error.set(null);
    const period = {
      fromDate: this.fromDate() || undefined,
      toDate: this.toDate() || undefined,
    } satisfies DatePeriod;
    this.service
      .statement(
        c.id,
        { pageIndex: this.pageIndex(), pageSize: this.pageSize(), ...period },
        force,
      )
      .subscribe({
        next: (res) => {
          this.statement.set(res);
          this.appliedPeriod.set(period);
          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.statement.set(null);
          this.loading.set(false);
          this.error.set(err?.message || 'تعذّر تحميل كشف حساب التصنيف');
        },
      });
  }
}
