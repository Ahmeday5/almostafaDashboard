import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';

import { ContractsService } from '../../services/contracts.service';
import { ContractListItem, ContractStatus } from '../../models/contract.model';
import { PAYMENT_TYPE_OPTIONS, PaymentType, paymentTypeBadge, paymentTypeLabel } from '../../constants/payment-type.const';
import { CONTRACT_STATUS_LABELS, contractStatusBadge, contractStatusLabel } from '../../constants/contract-status.const';

import { BadgeComponent } from '../../../../shared/components/badge/badge.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import { DateArPipe } from '../../../../shared/pipes/date-ar.pipe';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { ApiError } from '../../../../core/models/api-response.model';
import { LookupItem } from '../../../../core/models/lookup.model';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';
import { onInvalidate } from '../../../../core/utils/auto-refresh.util';
import { ToastService } from '../../../../core/services/toast.service';
import { HttpCacheService } from '../../../../core/services/http-cache.service';
import { AuthService } from '../../../../core/services/auth.service';
import { PERMISSIONS } from '../../../../core/constants/permissions.const';

import { RepsService } from '../../../reps/services/reps.service';
import { ClientFormModalComponent } from '../../../customers/components/client-form-modal/client-form-modal.component';
import { DirectContractModalComponent } from '../../../customers/components/direct-contract-modal/direct-contract-modal.component';

const DEFAULT_PAGE_SIZE = 10;
const REFETCH_DEBOUNCE_MS = 250;
/** `representativeId` filter value meaning "no representative". */
const MANAGEMENT_ID = 0;

type SourceFilter = '' | 'stock' | 'direct';

/**
 * Sales register (`GET /dashboard/contracts`) — cash and installment, stock
 * and direct. Also the home of the three sales entry points, kept apart from
 * the installment-clients screen: new stock contract, new direct contract,
 * new client.
 */
@Component({
  selector: 'app-contracts-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    BadgeComponent,
    PaginationComponent,
    CurrencyArPipe,
    DateArPipe,
    HasPermissionDirective,
    ClientFormModalComponent,
    DirectContractModalComponent,
  ],
  templateUrl: './contracts-list.component.html',
  styleUrl: './contracts-list.component.scss',
})
export class ContractsListComponent {
  private readonly svc = inject(ContractsService);
  private readonly reps = inject(RepsService);
  private readonly toast = inject(ToastService);
  private readonly cache = inject(HttpCacheService);
  private readonly auth = inject(AuthService);

  protected readonly PERMS = PERMISSIONS;
  protected readonly MANAGEMENT_ID = MANAGEMENT_ID;
  protected readonly paymentTypeOptions = PAYMENT_TYPE_OPTIONS;
  protected readonly statusOptions = Object.entries(CONTRACT_STATUS_LABELS).map(([value, label]) => ({
    value: value as ContractStatus,
    label,
  }));
  protected readonly typeLabel = paymentTypeLabel;
  protected readonly typeBadge = paymentTypeBadge;
  protected readonly statusLabel = contractStatusLabel;
  protected readonly statusBadge = contractStatusBadge;

  /** A representative only ever sees their own contracts — no owner filter. */
  protected readonly canFilterByRep = computed(() => this.auth.currentUser()?.role !== 'Representative');

  // ── data ──
  protected readonly rows = signal<ContractListItem[]>([]);
  protected readonly loading = signal(false);
  protected readonly count = signal(0);
  protected readonly totalPages = signal(0);
  protected readonly representatives = signal<LookupItem[]>([]);

  // ── filters ──
  protected readonly paymentType = signal<PaymentType | null>(null);
  protected readonly source = signal<SourceFilter>('');
  protected readonly status = signal<ContractStatus | ''>('');
  protected readonly representativeId = signal<number | null>(null);
  protected readonly fromDate = signal('');
  protected readonly toDate = signal('');
  protected readonly search = signal('');
  protected readonly pageIndex = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);

  protected readonly hasFilters = computed(
    () =>
      this.paymentType() !== null ||
      !!this.source() ||
      !!this.status() ||
      this.representativeId() !== null ||
      !!this.fromDate() ||
      !!this.toDate() ||
      !!this.search().trim(),
  );

  // ── modals ──
  protected readonly clientFormOpen = signal(false);
  protected readonly directOpen = signal(false);

  private readonly query = computed(() => ({
    pageIndex: this.pageIndex(),
    pageSize: this.pageSize(),
    paymentType: this.paymentType(),
    isDirect: this.source() === '' ? null : this.source() === 'direct',
    status: this.status(),
    representativeId: this.representativeId(),
    fromDate: this.fromDate(),
    toDate: this.toDate(),
    search: this.search(),
  }));

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      const q = this.query();
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => this.fetch(q), REFETCH_DEBOUNCE_MS);
    });

    for (const scope of ['contract', 'installment', 'payment', 'client']) {
      onInvalidate(this.cache, scope, () => this.refresh());
    }

    if (this.canFilterByRep()) {
      this.reps
        .lookup()
        .pipe(catchError(() => of([] as LookupItem[])))
        .subscribe((list) => this.representatives.set(list));
    }
  }

  private fetch(q: ReturnType<typeof this.query>, force = false): void {
    this.loading.set(true);
    this.svc.list(q, force).subscribe({
      next: (page) => {
        this.rows.set(page?.data ?? []);
        this.count.set(page?.count ?? 0);
        this.totalPages.set(page?.totalPages ?? 0);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.rows.set([]);
        this.count.set(0);
        this.totalPages.set(0);
        this.loading.set(false);
        this.toast.error(apiErrorToMessage(err, 'تعذّر تحميل العقود'));
      },
    });
  }

  protected refresh(): void {
    this.fetch(this.query(), true);
  }

  // ── filter handlers ──

  protected setPaymentType(raw: string): void {
    this.paymentType.set(raw === '' ? null : (Number(raw) as PaymentType));
    this.resetPage();
  }

  protected setSource(raw: string): void {
    this.source.set(raw as SourceFilter);
    this.resetPage();
  }

  protected setStatus(raw: string): void {
    this.status.set(raw as ContractStatus | '');
    this.resetPage();
  }

  protected setRepresentative(raw: string): void {
    this.representativeId.set(raw === '' ? null : Number(raw));
    this.resetPage();
  }

  protected setFromDate(v: string): void {
    this.fromDate.set(v);
    this.resetPage();
  }

  protected setToDate(v: string): void {
    this.toDate.set(v);
    this.resetPage();
  }

  protected onSearch(v: string): void {
    this.search.set(v);
    this.resetPage();
  }

  protected clearFilters(): void {
    this.paymentType.set(null);
    this.source.set('');
    this.status.set('');
    this.representativeId.set(null);
    this.fromDate.set('');
    this.toDate.set('');
    this.search.set('');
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

  // ── view helpers ──

  protected itemsSummary(c: ContractListItem): string {
    const names = (c.items ?? []).map((i) => i.productName).filter(Boolean) as string[];
    if (!names.length) return '—';
    return names.length > 2 ? `${names.slice(0, 2).join('، ')} +${names.length - 2}` : names.join('، ');
  }

  protected ownerName(c: ContractListItem): string {
    return c.representativeId ? c.representativeName || '—' : 'الإدارة';
  }

  // ── modals ──

  protected openDirect(): void {
    this.directOpen.set(true);
  }

  protected onDirectCreated(): void {
    this.directOpen.set(false);
    if (this.pageIndex() !== 1) this.pageIndex.set(1);
    else this.refresh();
  }
}
