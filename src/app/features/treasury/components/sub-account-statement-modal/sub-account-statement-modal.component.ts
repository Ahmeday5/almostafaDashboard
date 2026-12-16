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
import { Observable, firstValueFrom } from 'rxjs';
import { map } from 'rxjs/operators';

import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { BadgeComponent } from '../../../../shared/components/badge/badge.component';
import { WhatsappShareButtonComponent } from '../../../../shared/components/whatsapp-share-button/whatsapp-share-button.component';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import { DateArPipe } from '../../../../shared/pipes/date-ar.pipe';
import { ApiError } from '../../../../core/models/api-response.model';
import { DialogService } from '../../../../core/services/dialog.service';
import { PrintConfig, PrintService } from '../../../../core/services/print.service';
import { PdfExportService } from '../../../../core/services/pdf-export.service';
import { reportFromPrintConfig } from '../../../../core/pdf/pdf-report.template';
import { formatPrintCurrency, serialColumn } from '../../../../core/utils/print-format.util';
import { ToastService } from '../../../../core/services/toast.service';
import { fetchAllPages } from '../../../../core/utils/api-list.util';

import { VoucherType } from '../../../vouchers/enums/voucher.enums';
import {
  VOUCHER_TYPE_BADGE,
  VOUCHER_TYPE_LABELS,
} from '../../../vouchers/constants/voucher-labels';

import { SubAccountsService } from '../../services/sub-accounts.service';
import {
  SubAccount,
  SubAccountStatement,
  SubAccountVoucher,
} from '../../models/sub-account.model';
import { SubAccountVoucherEditModalComponent } from '../sub-account-voucher-edit-modal/sub-account-voucher-edit-modal.component';

const DEFAULT_PAGE_SIZE = 10;

/**
 * Per-account ledger (كشف حساب). Shows the account header plus a paginated,
 * running-balance list of its receipt/payment vouchers, and exports the full
 * ledger (every page) to a printable PDF or a WhatsApp-ready PDF file.
 */
@Component({
  selector: 'app-sub-account-statement-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ModalComponent,
    PaginationComponent,
    BadgeComponent,
    WhatsappShareButtonComponent,
    CurrencyArPipe,
    DateArPipe,
    SubAccountVoucherEditModalComponent,
  ],
  templateUrl: './sub-account-statement-modal.component.html',
  styleUrl: './sub-account-statement-modal.component.scss',
})
export class SubAccountStatementModalComponent {
  // ── inputs ──
  readonly open = input.required<boolean>();
  readonly account = input<SubAccount | null>(null);

  // ── outputs ──
  readonly closed = output<void>();

  // ── deps ──
  private readonly service = inject(SubAccountsService);
  private readonly printer = inject(PrintService);
  private readonly pdf = inject(PdfExportService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);

  // ── state ──
  protected readonly statement = signal<SubAccountStatement | null>(null);
  protected readonly loading = signal(false);
  protected readonly isPrinting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly deletingId = signal<number | null>(null);

  protected readonly pageIndex = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);
  protected readonly count = signal(0);
  protected readonly totalPages = signal(0);

  // ── edit-voucher dialog ──
  protected readonly editOpen = signal(false);
  protected readonly editTarget = signal<SubAccountVoucher | null>(null);

  // ── derived ──
  protected readonly header = computed(
    () => this.statement()?.account ?? this.account(),
  );
  protected readonly vouchers = computed(
    () => this.statement()?.vouchers.data ?? [],
  );
  protected readonly title = computed(() => {
    const a = this.header();
    return a ? `كشف حساب — ${a.name}` : 'كشف حساب فرعي';
  });

  /** Totals across the visible page — quick orientation, not the grand total. */
  protected readonly pageReceipts = computed(() => sumOf(this.vouchers(), VoucherType.Receipt));
  protected readonly pagePayments = computed(() => sumOf(this.vouchers(), VoucherType.Payment));

  protected readonly whatsappCaption = computed(() => {
    const a = this.header();
    if (!a) return '';
    return [`*كشف حساب: ${a.name}*`, `الرصيد الحالي: ${formatPrintCurrency(a.balance)}`].join('\n');
  });

  private lastAccountId: number | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(
      () => {
        if (!this.open()) return;
        const account = this.account();
        if (!account) return;
        this.resetIfNewAccount(account.id);
        const page = this.pageIndex();
        const size = this.pageSize();
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(
          () => this.fetch(account.id, page, size, false),
          120,
        );
      },
      { allowSignalWrites: true },
    );
  }

  // ─────────── template handlers ───────────

  protected close(): void {
    this.closed.emit();
  }

  protected refresh(): void {
    const account = this.account();
    if (!account) return;
    this.fetch(account.id, this.pageIndex(), this.pageSize(), true);
  }

  protected onPageChange(page: number): void {
    this.pageIndex.set(page);
  }

  protected onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    if (this.pageIndex() !== 1) this.pageIndex.set(1);
  }

  protected typeLabel(type: VoucherType): string {
    return VOUCHER_TYPE_LABELS[type] ?? type;
  }

  protected typeBadge(type: VoucherType) {
    return VOUCHER_TYPE_BADGE[type] ?? 'info';
  }

  protected isReceipt(type: VoucherType): boolean {
    return type === VoucherType.Receipt;
  }

  /**
   * Transfer-leg mirror rows (created by a direct sub-account-to-sub-account
   * transfer) carry no treasury and can't be edited/deleted through the
   * generic voucher endpoints — the backend rejects that with a 400.
   * Detected by the missing treasury only: voucher numbers are plain serials
   * and carry no type prefix.
   */
  protected isTransferLeg(v: SubAccountVoucher): boolean {
    return v.treasuryId == null;
  }

  // ─────────── export ───────────

  /** Prints every voucher in the ledger (all pages). */
  protected print(): void {
    const account = this.header();
    if (!account || this.isPrinting()) return;
    this.isPrinting.set(true);

    this.loadPrintConfig(account).subscribe({
      next: (config) => {
        this.isPrinting.set(false);
        this.printer.print(config);
      },
      error: () => {
        this.isPrinting.set(false);
        this.toast.error('تعذر تجهيز ملف الطباعة');
      },
    });
  }

  /** Same ledger as the printout (every page), as a PDF file for WhatsApp. */
  protected readonly buildStatementPdf = async (): Promise<string> => {
    const account = this.header();
    if (!account) throw new Error('No sub-account selected');
    const config = await firstValueFrom(this.loadPrintConfig(account));
    return this.pdf.renderReport(
      reportFromPrintConfig(config, {
        caption: `السندات (${config.rows.length.toLocaleString('ar-EG')})`,
        metrics: [
          { label: 'الرصيد الحالي', value: formatPrintCurrency(account.balance), emphasis: true },
          { label: 'إجمالي القبض', value: formatPrintCurrency(sumOf(config.rows, VoucherType.Receipt)), tone: 'positive' },
          { label: 'إجمالي الصرف', value: formatPrintCurrency(sumOf(config.rows, VoucherType.Payment)), tone: 'negative' },
          { label: 'عدد السندات', value: config.rows.length.toLocaleString('ar-EG') },
        ],
      }),
    );
  };

  private loadPrintConfig(account: SubAccount): Observable<PrintConfig<SubAccountVoucher>> {
    return fetchAllPages<SubAccountVoucher>((pageIndex, pageSize) =>
      this.service
        .refreshStatement(account.id, { pageIndex, pageSize })
        .pipe(map((s) => s.vouchers)),
    ).pipe(
      map((unordered): PrintConfig<SubAccountVoucher> => {
        // Oldest → newest, so the running balance reads top-to-bottom.
        const rows = [...unordered].sort(
          (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
        );
        return {
          title: 'كشف حساب فرعي',
          subtitle: account.name,
          meta: [
            { label: 'رقم الهاتف', value: account.phoneNumber || '—' },
            { label: 'الرصيد الحالي', value: formatPrintCurrency(account.balance) },
            { label: 'عدد السندات', value: String(rows.length) },
          ],
          orientation: 'landscape',
          columns: [
            { key: 'date', header: 'التاريخ', align: 'center', format: 'shortDate' },
            serialColumn(rows),
            {
              key: (r) => (r.type === VoucherType.Receipt ? r.amount : null),
              header: 'سند القبض',
              align: 'end',
              format: 'currency',
              bold: true,
              tone: 'positive',
            },
            {
              key: (r) => (r.type === VoucherType.Payment ? r.amount : null),
              header: 'سند الصرف',
              align: 'end',
              format: 'currency',
              bold: true,
              tone: 'negative',
            },
            { key: 'balanceAfter', header: 'الرصيد بعد', align: 'end', format: 'currency', tone: 'info' },
            { key: 'notes', header: 'ملاحظات', align: 'start' },
          ],
          totals: {
            label: 'الإجمالي',
            labelColSpan: 2,
            cells: [
              { text: formatPrintCurrency(sumOf(rows, VoucherType.Receipt)), tone: 'positive' },
              { text: formatPrintCurrency(sumOf(rows, VoucherType.Payment)), tone: 'negative' },
              { text: formatPrintCurrency(account.balance), tone: 'info' },
              '',
            ],
          },
          rows,
        };
      }),
    );
  }

  // ─────────── edit / delete ───────────

  protected openEditVoucher(v: SubAccountVoucher): void {
    if (this.isTransferLeg(v)) {
      this.toast.error('لا يمكن تعديل هذا السند لأنه ناتج عن عملية تحويل بين حسابين فرعيين.');
      return;
    }
    this.editTarget.set(v);
    this.editOpen.set(true);
  }

  protected closeEditVoucher(): void {
    this.editOpen.set(false);
    this.editTarget.set(null);
  }

  protected onVoucherEdited(): void {
    this.closeEditVoucher();
    this.refresh();
  }

  protected async confirmDeleteVoucher(v: SubAccountVoucher): Promise<void> {
    if (this.isTransferLeg(v)) {
      this.toast.error('لا يمكن حذف هذا السند لأنه ناتج عن عملية تحويل بين حسابين فرعيين.');
      return;
    }
    const ok = await this.dialog.confirm({
      title: 'حذف السند',
      message: `هل أنت متأكد من حذف سند "${v.voucherNumber}"؟ سيتم عكس أثره على رصيد الحساب. هذا الإجراء لا يمكن التراجع عنه.`,
      confirmText: 'حذف',
      cancelText: 'إلغاء',
      type: 'danger',
    });
    if (!ok) return;

    this.deletingId.set(v.id);
    this.service.deleteVoucher(v.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        this.toast.success('تم حذف السند بنجاح');
        this.refresh();
      },
      error: (err: ApiError) => {
        this.deletingId.set(null);
        this.toast.error(err?.message || 'فشل حذف السند');
      },
    });
  }

  // ─────────── internals ───────────

  private resetIfNewAccount(id: number): void {
    if (this.lastAccountId === id) return;
    this.lastAccountId = id;
    this.statement.set(null);
    this.error.set(null);
    if (this.pageIndex() !== 1) this.pageIndex.set(1);
  }

  private fetch(
    id: number,
    pageIndex: number,
    pageSize: number,
    force: boolean,
  ): void {
    this.loading.set(true);
    this.error.set(null);

    const stream$ = force
      ? this.service.refreshStatement(id, { pageIndex, pageSize })
      : this.service.statement(id, { pageIndex, pageSize });

    stream$.subscribe({
      next: (res) => {
        this.statement.set(res);
        this.count.set(res.vouchers.count ?? 0);
        this.totalPages.set(res.vouchers.totalPages ?? 0);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.statement.set(null);
        this.count.set(0);
        this.totalPages.set(0);
        this.error.set(err?.message || 'تعذّر تحميل كشف الحساب — حاول مرة أخرى');
        this.loading.set(false);
      },
    });
  }
}

function sumOf(rows: readonly SubAccountVoucher[], type: VoucherType): number {
  return rows.filter((r) => r.type === type).reduce((s, r) => s + (r.amount ?? 0), 0);
}
