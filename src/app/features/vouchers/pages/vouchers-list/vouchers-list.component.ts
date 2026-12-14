import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { VouchersService } from '../../services/vouchers.service';
import { VoucherDetailDto, VoucherDto } from '../../models/voucher.model';
import { ReferenceType, VoucherSortBy, VoucherType } from '../../enums/voucher.enums';
import {
  VOUCHER_SORT_OPTIONS,
  VOUCHER_TYPE_BADGE,
  VOUCHER_TYPE_LABELS,
  VOUCHER_TYPE_OPTIONS,
  partyTypeBadge,
  referenceTypeBadge,
} from '../../constants/voucher-labels';
import { partyDisplayName } from '../../utils/party-name.util';
import { VoucherFormModalComponent } from '../../components/voucher-form-modal/voucher-form-modal.component';

import { BadgeComponent, BadgeType } from '../../../../shared/components/badge/badge.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import { DateArPipe } from '../../../../shared/pipes/date-ar.pipe';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { ApiError } from '../../../../core/models/api-response.model';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';
import { ToastService } from '../../../../core/services/toast.service';
import { HttpCacheService } from '../../../../core/services/http-cache.service';
import { DialogService } from '../../../../core/services/dialog.service';
import { PrintService } from '../../../../core/services/print.service';
import { AuthService } from '../../../../core/services/auth.service';
import { onInvalidate } from '../../../../core/utils/auto-refresh.util';
import { PERMISSIONS } from '../../../../core/constants/permissions.const';
import { serialColumn } from '../../../../core/utils/print-format.util';
import { fetchAllPages } from '../../../../core/utils/api-list.util';

const DEFAULT_PAGE_SIZE = 10;
const REFETCH_DEBOUNCE_MS = 200;

/**
 * Vouchers ledger. Ordering, filtering and every label come from the server
 * (`sortBy`, `typeAr`, `partyTypeAr`, `referenceTypeAr`); edit / delete
 * availability is decided per row by `canEdit` / `canDelete`.
 */
@Component({
  selector: 'app-vouchers-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    RouterLink,
    BadgeComponent,
    PaginationComponent,
    ModalComponent,
    CurrencyArPipe,
    DateArPipe,
    HasPermissionDirective,
    VoucherFormModalComponent,
  ],
  templateUrl: './vouchers-list.component.html',
  styleUrl: './vouchers-list.component.scss',
})
export class VouchersListComponent {
  private readonly svc = inject(VouchersService);
  private readonly toast = inject(ToastService);
  private readonly cache = inject(HttpCacheService);
  private readonly printer = inject(PrintService);
  private readonly dialog = inject(DialogService);
  private readonly auth = inject(AuthService);

  protected readonly PERMS = PERMISSIONS;
  protected readonly typeOptions = VOUCHER_TYPE_OPTIONS;
  protected readonly sortOptions = VOUCHER_SORT_OPTIONS;
  protected readonly partyTypeBadge = partyTypeBadge;
  protected readonly referenceBadge = referenceTypeBadge;

  /** Treasury write access — required on top of the row's own `canEdit` / `canDelete`. */
  protected readonly canManage = computed(() =>
    this.auth.hasPermission(PERMISSIONS.treasuryFullAccess),
  );

  // ── data ──
  protected readonly vouchers = signal<VoucherDto[]>([]);
  protected readonly loading = signal(false);
  protected readonly isPrinting = signal(false);
  protected readonly deletingId = signal<number | null>(null);
  /** Group rows currently expanded inline. */
  protected readonly expanded = signal<ReadonlySet<number>>(new Set());

  // ── filters ──
  protected readonly typeFilter = signal<VoucherType | ''>('');
  protected readonly sortBy = signal<VoucherSortBy>(VoucherSortBy.Number);
  protected readonly searchTerm = signal('');
  protected readonly pageIndex = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);

  // ── server pagination meta ──
  protected readonly count = signal(0);
  protected readonly totalPages = signal(0);

  // ── create / edit modal ──
  protected readonly formOpen = signal(false);
  protected readonly formTarget = signal<VoucherDto | null>(null);

  // ── detail modal ──
  protected readonly detailOpen = signal(false);
  protected readonly detailVoucher = signal<VoucherDto | null>(null);
  /** Full record — loaded for installment vouchers (allocations + client link). */
  protected readonly detailFull = signal<VoucherDetailDto | null>(null);
  protected readonly detailFullLoading = signal(false);

  // ── derived ──
  protected readonly hasFilters = computed(
    () => !!this.typeFilter() || this.searchTerm().trim().length > 0,
  );
  protected readonly totalAmount = computed(() =>
    this.vouchers().reduce((sum, v) => sum + (v.amount ?? 0), 0),
  );
  protected readonly receiptCount = computed(
    () => this.vouchers().filter((v) => v.type === VoucherType.Receipt).length,
  );
  protected readonly paymentCount = computed(
    () => this.vouchers().filter((v) => v.type === VoucherType.Payment).length,
  );

  private readonly fetchTrigger = computed(() => ({
    pageIndex: this.pageIndex(),
    pageSize: this.pageSize(),
    type: this.typeFilter(),
    search: this.searchTerm().trim(),
    sortBy: this.sortBy(),
  }));

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      const trigger = this.fetchTrigger();
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => this.fetch(trigger), REFETCH_DEBOUNCE_MS);
    });

    // Any treasury / installment / contract write may produce a voucher.
    for (const scope of ['treasur', 'installment', 'invoice', 'payment', 'contract']) {
      onInvalidate(this.cache, scope, () => this.refresh());
    }
  }

  // ─────────── data ───────────

  private fetch(trigger: ReturnType<typeof this.fetchTrigger>, force = false): void {
    this.loading.set(true);
    this.svc.list(trigger, force).subscribe({
      next: (page) => {
        this.vouchers.set(page?.data ?? []);
        this.count.set(page?.count ?? 0);
        this.totalPages.set(page?.totalPages ?? 0);
        this.expanded.set(new Set());
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.vouchers.set([]);
        this.count.set(0);
        this.totalPages.set(0);
        this.loading.set(false);
        this.toast.error(apiErrorToMessage(err, 'تعذّر تحميل السندات'));
      },
    });
  }

  protected refresh(): void {
    this.fetch(this.fetchTrigger(), true);
  }

  // ─────────── create / edit ───────────

  protected openCreate(): void {
    this.formTarget.set(null);
    this.formOpen.set(true);
  }

  protected openEdit(v: VoucherDto): void {
    if (!this.isEditable(v)) return;
    this.formTarget.set(v);
    this.formOpen.set(true);
  }

  protected closeForm(): void {
    this.formOpen.set(false);
    this.formTarget.set(null);
  }

  protected onSaved(saved: VoucherDto): void {
    const wasEdit = !!this.formTarget();
    this.closeForm();
    if (wasEdit) {
      // The PUT response is the updated row — patch in place, no refetch needed.
      this.vouchers.update((rows) => rows.map((r) => (r.id === saved.id ? saved : r)));
      if (this.detailVoucher()?.id === saved.id) this.detailVoucher.set(saved);
      return;
    }
    if (this.pageIndex() !== 1) this.pageIndex.set(1);
    else this.refresh();
  }

  // ─────────── delete ───────────

  protected async confirmDelete(v: VoucherDto): Promise<void> {
    if (!this.isDeletable(v) || this.deletingId() !== null) return;
    const ok = await this.dialog.confirm({
      title: `حذف السند ${v.voucherNumber}`,
      message: `سيتم عكس أثر السند على الخزنة والأرصدة.\nهل تريد حذف ${v.typeAr} بقيمة ${v.amount.toLocaleString('ar-EG')} ج.م؟`,
      confirmText: 'حذف السند',
      cancelText: 'تراجع',
      type: 'danger',
    });
    if (!ok) return;

    this.deletingId.set(v.id);
    this.svc.delete(v.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        if (this.detailVoucher()?.id === v.id) this.closeDetail();
        this.toast.success(`تم حذف السند ${v.voucherNumber}`);
        this.refresh();
      },
      error: (err: ApiError) => {
        this.deletingId.set(null);
        this.toast.error(apiErrorToMessage(err, 'تعذّر حذف السند'));
      },
    });
  }

  // ─────────── row capabilities ───────────

  protected isEditable(v: VoucherDto): boolean {
    return this.canManage() && !v.isGroup && v.canEdit;
  }

  protected isDeletable(v: VoucherDto): boolean {
    return this.canManage() && !v.isGroup && v.canDelete;
  }

  /** Why a row has no actions — shown in place of the buttons. */
  protected lockedHint(v: VoucherDto): string {
    if (v.editHint) return v.editHint;
    return v.isGroup ? 'السند المجمّع لا يمكن تعديله أو حذفه' : 'لا يمكن تعديل هذا السند';
  }

  // ─────────── grouped rows ───────────

  protected isExpanded(v: VoucherDto): boolean {
    return this.expanded().has(v.id);
  }

  protected toggleGroup(v: VoucherDto): void {
    this.expanded.update((set) => {
      const next = new Set(set);
      next.has(v.id) ? next.delete(v.id) : next.add(v.id);
      return next;
    });
  }

  // ─────────── detail modal ───────────

  protected openDetail(v: VoucherDto): void {
    this.detailVoucher.set(v);
    this.detailFull.set(null);
    this.detailOpen.set(true);
    if (!this.isInstallmentVoucher(v)) return;

    this.detailFullLoading.set(true);
    this.svc.getById(v.id).subscribe({
      next: (detail) => {
        // Ignore a late response for a voucher the user already navigated away from.
        if (this.detailVoucher()?.id === v.id) this.detailFull.set(detail);
        this.detailFullLoading.set(false);
      },
      error: (err: ApiError) => {
        this.detailFullLoading.set(false);
        this.toast.error(apiErrorToMessage(err, 'تعذّر تحميل توزيع السند على الأقساط'));
      },
    });
  }

  protected closeDetail(): void {
    this.detailOpen.set(false);
    this.detailFull.set(null);
  }

  // ─────────── filters ───────────

  protected onTypeChange(value: string): void {
    this.typeFilter.set(value as VoucherType | '');
    this.resetPage();
  }

  protected onSortChange(value: string): void {
    this.sortBy.set(value as VoucherSortBy);
    this.resetPage();
  }

  protected onSearch(value: string): void {
    this.searchTerm.set(value);
    this.resetPage();
  }

  protected clearSearch(): void {
    if (!this.searchTerm()) return;
    this.searchTerm.set('');
    this.resetPage();
  }

  protected clearFilters(): void {
    this.typeFilter.set('');
    this.searchTerm.set('');
    this.resetPage();
  }

  protected onPageChange(page: number): void {
    this.pageIndex.set(page);
  }

  protected onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.resetPage();
  }

  private resetPage(): void {
    if (this.pageIndex() !== 1) this.pageIndex.set(1);
  }

  // ─────────── print ───────────

  /** Exports every voucher matching the active filters, in the on-screen order. */
  protected printVouchers(): void {
    if (this.isPrinting()) return;
    this.isPrinting.set(true);
    const { type, search, sortBy } = this.fetchTrigger();

    fetchAllPages<VoucherDto>((pageIndex, pageSize) =>
      this.svc.list({ pageIndex, pageSize, type, search, sortBy }, true),
    ).subscribe({
      next: (rows) => {
        this.isPrinting.set(false);
        const total = rows.reduce((s, r) => s + (r.amount ?? 0), 0);
        const meta: Array<{ label: string; value: string }> = [];
        if (type) meta.push({ label: 'النوع', value: VOUCHER_TYPE_LABELS[type] });
        if (search) meta.push({ label: 'بحث', value: search });

        this.printer.print<VoucherDto>({
          title: 'سجل السندات المالية',
          subtitle: 'سندات القبض والصرف',
          meta,
          orientation: 'landscape',
          columns: [
            { ...serialColumn(rows), bold: true },
            { key: 'voucherNumber', header: 'رقم السند', align: 'center' },
            { key: 'typeAr', header: 'النوع', align: 'center' },
            { key: 'amount', header: 'المبلغ', align: 'end', format: 'currency', bold: true },
            { key: 'treasuryName', header: 'الخزينة', align: 'start', format: (v) => (v as string) || '—' },
            { key: 'partyTypeAr', header: 'نوع الجهة', align: 'center', format: (v) => (v as string) || '—' },
            {
              key: 'partyName',
              header: 'الجهة',
              align: 'start',
              bold: true,
              format: (_, row) => this.partyName(row),
            },
            { key: 'referenceTypeAr', header: 'المرجع', align: 'center', format: (v) => (v as string) || '—' },
            { key: 'date', header: 'التاريخ', align: 'center', format: 'shortDate' },
            {
              key: 'notes',
              header: 'ملاحظات',
              align: 'start',
              format: (v) => this.cleanNotes(v as string | null),
            },
          ],
          totals: {
            label: 'الإجمالي',
            labelColSpan: 3,
            cells: [`${Math.round(total).toLocaleString('ar-EG')} ج.م`, '', '', '', '', '', ''],
          },
          rows,
        });
      },
      error: () => {
        this.isPrinting.set(false);
        this.toast.error('تعذر تجهيز ملف الطباعة');
      },
    });
  }

  // ─────────── view helpers ───────────

  protected partyName(v: VoucherDto): string {
    if (v.isGroup) return `المساهمين (${v.groupLines?.length ?? 0})`;
    return partyDisplayName(v.partyName, v.referenceType);
  }

  protected isInstallmentVoucher(v: VoucherDto): boolean {
    return v.referenceType === ReferenceType.Installment;
  }

  protected typeBadge(type: VoucherType): BadgeType {
    return VOUCHER_TYPE_BADGE[type] ?? 'info';
  }

  protected isReceipt(type: VoucherType): boolean {
    return type === VoucherType.Receipt;
  }

  /** Strips repetitive `"Payment Method: cash."` prefixes for tighter rows. */
  protected cleanNotes(notes: string | null): string {
    if (!notes) return '—';
    const trimmed = notes.replace(/Payment Method:\s*\w+\.?/i, '').trim();
    return trimmed || '—';
  }
}
