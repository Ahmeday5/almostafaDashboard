import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { RepStatementViewComponent } from '../rep-statement-view/rep-statement-view.component';
import { RepsService } from '../../services/reps.service';
import {
  RepresentativeStatement,
  RepStatementContractRow,
  RepStatementContractsTotals,
} from '../../models/rep.model';
import { CommonModule } from '@angular/common';
import { Observable, firstValueFrom } from 'rxjs';
import { map, tap } from 'rxjs/operators';
import { PrintColumn, PrintConfig, PrintService } from '../../../../core/services/print.service';
import { WhatsappShareButtonComponent } from '../../../../shared/components/whatsapp-share-button/whatsapp-share-button.component';
import { PdfExportService } from '../../../../core/services/pdf-export.service';
import { reportFromPrintConfig } from '../../../../core/pdf/pdf-report.template';
import { formatPrintCurrency } from '../../../../core/utils/print-format.util';
import { fetchAllPages } from '../../../../core/utils/api-list.util';
import { contractStatusLabel } from '../../../contracts/constants/contract-status.const';
import { AuthService } from '../../../../core/services/auth.service';
import { PERMISSIONS } from '../../../../core/constants/permissions.const';

/**
 * Admin-facing wrapper that loads a specific representative's account
 * statement (`representatives/{id}/statement`) and renders it through the
 * shared {@link RepStatementViewComponent}. Paging is owned here so the
 * presentational view stays a pure projection.
 */
@Component({
  selector: 'app-rep-statement-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalComponent, RepStatementViewComponent, CommonModule, WhatsappShareButtonComponent],
  template: `
    <app-modal
      [open]="open()"
      [title]="(isManagement() ? 'كشف حساب الإدارة' : 'كشف حساب المندوب' + (representativeName() ? ' — ' + representativeName() : ''))"
      size="xl"
      (closed)="closed.emit()"
    >
      <app-rep-statement-view
        [statement]="statement()"
        [loading]="loading()"
        [pageIndex]="pageIndex()"
        [pageSize]="pageSize()"
        [search]="search()"
        [canOpenClient]="canOpenClient"
        (pageChange)="pageIndex.set($event)"
        (pageSizeChange)="onPageSize($event)"
        (searchChange)="onSearch($event)"
      />

      <ng-container modal-footer>
        <button type="button" class="btn" (click)="closed.emit()">إغلاق</button>
        <button
          type="button"
          class="btn btn-bl d-inline-flex align-items-center gap-1"
          [disabled]="!statement() || loading() || isPrinting()"
          (click)="printStatement()"
          title="طباعة"
        >
          @if (isPrinting()) {
            <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
          }
          <span>🖨 طباعة PDF</span>
        </button>
        @if (statement(); as snap) {
          <app-whatsapp-share-button
            [pdf]="buildStatementPdf"
            [phone]="snap.representative.phoneNumber"
            [fileName]="'كشف-حساب-' + snap.representative.fullName"
            [caption]="whatsappCaption()"
            [small]="false"
            [disabled]="loading()"
          />
        }
      </ng-container>
    </app-modal>
  `,
})
export class RepStatementModalComponent {
  private readonly service = inject(RepsService);
  private readonly printer = inject(PrintService);
  private readonly pdf = inject(PdfExportService);

  readonly open = input.required<boolean>();
  readonly representativeId = input<number | null>(null);
  readonly representativeName = input<string>('');
  /** "الإدارة" has id 0 and owns no commission. */
  protected readonly isManagement = computed(() => this.representativeId() === 0);

  readonly closed = output<void>();

  protected readonly canOpenClient = inject(AuthService).hasPermission(PERMISSIONS.clientsView);

  protected readonly statement = signal<RepresentativeStatement | null>(null);
  protected readonly loading = signal(false);
  protected readonly pageIndex = signal(1);
  protected readonly pageSize = signal(10);
  protected readonly search = signal('');
  protected readonly isPrinting = signal(false);

  private debounce: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Reset paging + search whenever a different representative is opened.
    effect(
      () => {
        this.representativeId();
        this.pageIndex.set(1);
        this.search.set('');
        this.statement.set(null);
      },
      { allowSignalWrites: true },
    );

    // Fetch on open + whenever the page/size/search/representative changes.
    effect(
      () => {
        const id = this.representativeId();
        const pageIndex = this.pageIndex();
        const pageSize = this.pageSize();
        const search = this.search().trim();
        if (!this.open() || id == null) return;

        this.loading.set(true);
        if (this.debounce) clearTimeout(this.debounce);
        this.debounce = setTimeout(() => {
          this.service.statement(id, { pageIndex, pageSize, search }).subscribe({
            next: (res) => {
              this.statement.set(res);
              this.loading.set(false);
            },
            error: () => {
              this.statement.set(null);
              this.loading.set(false);
            },
          });
        }, 300);
      },
      { allowSignalWrites: true },
    );
  }

  protected onPageSize(size: number): void {
    this.pageSize.set(size);
    this.pageIndex.set(1);
  }

  protected onSearch(value: string): void {
    this.search.set(value);
    if (this.pageIndex() !== 1) this.pageIndex.set(1);
  }

  /**
   * Exports the full statement (not just the current page) as PDF via the
   * unified {@link PrintService}. We fetch every contract row from the server
   * so the printed document is consistent regardless of the active page size.
   */
  protected printStatement(): void {
    const id = this.representativeId();
    if (id == null || this.isPrinting()) return;
    this.isPrinting.set(true);

    this.loadPrintConfig(id).subscribe({
      next: (config) => {
        this.printer.print(config);
        this.isPrinting.set(false);
      },
      error: () => this.isPrinting.set(false),
    });
  }

  // ─────────── whatsapp ───────────

  protected readonly whatsappCaption = computed(() => {
    const snap = this.statement();
    if (!snap) return '';
    const sum = snap.summary;
    const lines = [
      `كشف حساب ${this.isManagement() ? '' : 'المندوب: '}${snap.representative.fullName}`,
      `عدد العقود: ${sum.contractsCount}`,
      `إجمالي المبيعات: ${formatPrintCurrency(sum.totalSales)}`,
    ];
    if (!this.isManagement()) {
      lines.push(
        `إجمالي العمولة: ${formatPrintCurrency(sum.totalCommission)}`,
        `العمولة المستحقة: ${formatPrintCurrency(sum.outstandingCommission)}`,
      );
    }
    return lines.join('\n');
  });

  /** Same report as the printout (every page), as a PDF file for WhatsApp. */
  protected readonly buildStatementPdf = async (): Promise<string> => {
    const id = this.representativeId();
    if (id == null) throw new Error('No representative selected');
    const config = await firstValueFrom(this.loadPrintConfig(id));
    const sum = this.statement()?.summary;
    return this.pdf.renderReport(reportFromPrintConfig(config, {
      caption: `العقود (${config.rows.length.toLocaleString('ar-EG')})`,
      metrics: sum
        ? [
            { label: 'إجمالي المبيعات', value: formatPrintCurrency(sum.totalSales), emphasis: true },
            { label: 'إجمالي الربح', value: formatPrintCurrency(sum.totalProfit), tone: 'positive' },
            ...(this.isManagement()
              ? []
              : [
                  { label: 'إجمالي العمولة', value: formatPrintCurrency(sum.totalCommission), tone: 'accent' as const },
                  { label: 'العمولة المصروفة', value: formatPrintCurrency(sum.paidCommission) },
                  {
                    label: 'العمولة المستحقة',
                    value: formatPrintCurrency(sum.outstandingCommission),
                    tone: sum.outstandingCommission > 0 ? ('negative' as const) : ('positive' as const),
                  },
                ]),
          ]
        : undefined,
    }));
  };

  /**
   * The full statement (every page, no search filter) plus the server's
   * totals row, captured from the first page — totals span all contracts.
   */
  private loadPrintConfig(id: number): Observable<PrintConfig<RepStatementContractRow>> {
    let totals: RepStatementContractsTotals | null = null;
    return fetchAllPages<RepStatementContractRow>((pageIndex, pageSize) =>
      this.service.statement(id, { pageIndex, pageSize }).pipe(
        tap((res) => (totals ??= res.totals ?? null)),
        map((res) => res.contracts),
      ),
    ).pipe(map((rows) => this.buildPrintConfig(rows, totals)));
  }

  private buildPrintConfig(
    rows: RepStatementContractRow[],
    totals: RepStatementContractsTotals | null,
  ): PrintConfig<RepStatementContractRow> {
    const snap = this.statement();
    const rep = snap?.representative;
    const sum = snap?.summary;

    const mgmt = this.isManagement();
    const meta: Array<{ label: string; value: string }> = [];
    if (rep && mgmt) {
      meta.push({ label: 'رصيد الخزنة', value: this.fmtCurrency(rep.treasuryBalance) });
    } else if (rep) {
      meta.push({ label: 'المندوب', value: rep.fullName });
      if (rep.phoneNumber) meta.push({ label: 'الهاتف', value: rep.phoneNumber });
      meta.push({ label: 'نسبة الربح', value: `${rep.profitRatePercent}%` });
      meta.push({ label: 'رصيد الخزنة', value: this.fmtCurrency(rep.treasuryBalance) });
    }
    if (sum?.firstContractDate && sum?.lastContractDate) {
      meta.push({
        label: 'الفترة',
        value: `${this.fmtDate(sum.firstContractDate)} → ${this.fmtDate(sum.lastContractDate)}`,
      });
    }

    const money = (v: number | undefined) => (v == null ? null : this.fmtCurrency(v));

    return {
      title: mgmt ? 'كشف حساب الإدارة' : 'كشف حساب المندوب',
      subtitle: rep ? rep.fullName : undefined,
      meta,
      orientation: 'landscape',
      columns: [
        { key: 'contractId',  header: 'العقد',  align: 'center', format: (v) => `#${v}` },
        { key: 'clientName',  header: 'العميل', align: 'start', bold: true },
        { key: (r) => r.productName || '—', header: 'المنتج', align: 'start' },
        { key: 'quantity',    header: 'الكمية', align: 'center', format: 'number' },
        { key: 'downPayment', header: 'المقدم', align: 'end', format: 'currency' },
        { key: 'saleAmount',  header: 'قيمة البيع', align: 'end', format: 'currency', bold: true },
        { key: 'paidAmount',  header: 'المسدد', align: 'end', format: 'currency' },
        { key: 'remainingAmount', header: 'الباقي', align: 'end', format: 'currency' },
        {
          key: 'overdueAmount',
          header: 'المتأخر',
          align: 'end',
          format: (v, r) =>
            r.overdueInstallmentsCount > 0
              ? `${this.fmtCurrency(Number(v))} (${r.overdueInstallmentsCount})`
              : '—',
        },
        { key: 'cost',   header: 'التكلفة', align: 'end', format: 'currency' },
        { key: (r) => this.fmtCurrency(r.profit), header: 'الربح', align: 'end', bold: true },
        { key: (r) => this.fmtCurrency(r.collectedProfit), header: 'الربح المحصل', align: 'end' },
        { key: (r) => this.fmtCurrency(r.remainingProfit), header: 'الربح الباقي', align: 'end' },
        ...(mgmt
          ? []
          : ([
              {
                key: (r) =>
                  r.representativeCommissionPercent !== null && r.representativeCommissionPercent !== undefined
                    ? `${r.representativeCommissionPercent}%`
                    : '—',
                header: 'نسبة المندوب %',
                align: 'center',
              },
              // Signed: a loss-making contract yields a negative commission.
              { key: (r) => this.fmtCurrency(r.representativeCommission), header: 'عمولة المندوب', align: 'end' },
              { key: (r) => this.fmtCurrency(r.commission), header: 'العمولة المستحقة', align: 'end', bold: true },
            ] satisfies PrintColumn<RepStatementContractRow>[])),
        { key: 'status', header: 'الحالة', align: 'center', format: (v) => contractStatusLabel(v as string) },
        { key: 'dateOfSale', header: 'تاريخ البيع', align: 'center', format: 'shortDate' },
      ],
      totals: totals
        ? {
            label: `الإجمالي (${totals.contractsCount} عقد — بدون الملغاة)`,
            labelColSpan: 3,
            cells: [
              String(totals.quantity),
              money(totals.downPayment),
              money(totals.saleAmount),
              money(totals.paidAmount),
              money(totals.remainingAmount),
              totals.overdueInstallmentsCount > 0
                ? `${this.fmtCurrency(totals.overdueAmount)} (${totals.overdueInstallmentsCount})`
                : '—',
              money(totals.cost),
              money(totals.profit),
              money(totals.collectedProfit),
              money(totals.remainingProfit),
              ...(mgmt
                ? []
                : [null, this.fmtCurrency(totals.representativeCommission), this.fmtCurrency(totals.commission)]),
              null,
              null,
            ],
          }
        : undefined,
      rows,
    };
  }

  private fmtCurrency(value: number): string {
    const n = Math.round(value ?? 0);
    return `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('ar-EG')} ج.م`;
  }

  private fmtDate(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? '—'
      : `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
  }
}
