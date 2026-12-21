import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subscription, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import { FormMode } from '../../../../shared/models/form-mode.model';
import { injectPinnedIds } from '../../../../shared/utils/pinned-ids.util';
import { AuthService } from '../../../../core/services/auth.service';
import { DialogService } from '../../../../core/services/dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { HttpCacheService } from '../../../../core/services/http-cache.service';
import { onInvalidate } from '../../../../core/utils/auto-refresh.util';
import { fetchAllPages } from '../../../../core/utils/api-list.util';
import { ApiError } from '../../../../core/models/api-response.model';

import { SubAccountsService } from '../../services/sub-accounts.service';
import { TreasuryService } from '../../services/treasury.service';
import { RepsService } from '../../../reps/services/reps.service';
import {
  SubAccount,
  SubAccountSort,
  SubAccountTransfer,
  SubAccountVoucher,
  SubAccountsQuery,
} from '../../models/sub-account.model';
import {
  SUB_ACCOUNT_SORT_OPTIONS,
  SubAccountSortColumn,
  columnSortDirection,
  nextColumnSort,
  parseSubAccountSort,
  sortPinnedAccounts,
  subAccountOwnerLabel,
} from '../../constants/sub-account-list.const';
import { LookupItem } from '../../../../core/models/lookup.model';
import { SearchableSelectOption } from '../../../../shared/components/searchable-select/searchable-select.component';
import { SubAccountFormModalComponent } from '../sub-account-form-modal/sub-account-form-modal.component';
import { SubAccountVoucherModalComponent } from '../sub-account-voucher-modal/sub-account-voucher-modal.component';
import { SubAccountStatementModalComponent } from '../sub-account-statement-modal/sub-account-statement-modal.component';
import { SubAccountTransferModalComponent } from '../sub-account-transfer-modal/sub-account-transfer-modal.component';
import { TreasuryLookupItem } from '../../models/treasury-lookup.model';

const DEFAULT_PAGE_SIZE = 10;
const REFETCH_DEBOUNCE_MS = 250;

/** URL query keys — the list state survives a refresh and can be shared as a link. */
const QP = { search: 'search', representativeId: 'representativeId', sort: 'sort' } as const;

/**
 * Self-contained management surface for treasury sub-accounts — a single card
 * rendered on the sub-accounts page, gated to Admin / GeneralManager by the
 * host.
 *
 * Owns the list and its child dialogs (create/edit, add voucher, per-account
 * statement, transfer-between-accounts), so the host only has to drop
 * `<app-sub-accounts-panel />` into the page. The read-only vouchers and
 * transfers logs live in their own sibling components on that same page.
 *
 * Search, representative filter, sort and paging all run server-side; the
 * search / representative / sort are mirrored in the URL. Pinned accounts (a
 * per-user preference) are fetched by id and always listed on top — on every
 * page and under any filter — in the current sort order, and are never
 * repeated in the server rows.
 */
@Component({
  selector: 'app-sub-accounts-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PaginationComponent,
    CurrencyArPipe,
    SubAccountFormModalComponent,
    SubAccountVoucherModalComponent,
    SubAccountStatementModalComponent,
    SubAccountTransferModalComponent,
  ],
  templateUrl: './sub-accounts-panel.component.html',
  styleUrl: './sub-accounts-panel.component.scss',
})
export class SubAccountsPanelComponent {
  private readonly service = inject(SubAccountsService);
  private readonly treasuryService = inject(TreasuryService);
  private readonly repsService = inject(RepsService);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly cache = inject(HttpCacheService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly pins = injectPinnedIds('sub-accounts');

  /** Representatives only ever receive their own accounts — no filter for them. */
  protected readonly showRepFilter = !inject(AuthService).hasRole('Representative');

  // ── data ──
  private readonly pageRows = signal<SubAccount[]>([]);
  private readonly pinnedRows = signal<SubAccount[]>([]);
  protected readonly loading = signal(false);

  // ── filters (seeded from the URL) ──
  private readonly initialParams = this.route.snapshot.queryParamMap;
  protected readonly searchTerm = signal(this.initialParams.get(QP.search) ?? '');
  protected readonly representativeId = signal<number | null>(
    toRepresentativeId(this.initialParams.get(QP.representativeId)),
  );
  protected readonly sort = signal<SubAccountSort>(
    parseSubAccountSort(this.initialParams.get(QP.sort)),
  );
  protected readonly pageIndex = signal(1);
  protected readonly pageSize = signal(DEFAULT_PAGE_SIZE);

  // ── server pagination meta ──
  protected readonly count = signal(0);
  protected readonly totalPages = signal(0);

  protected readonly sortOptions = SUB_ACCOUNT_SORT_OPTIONS;
  protected readonly pinnedIds = this.pins.ids;
  protected readonly ownerLabel = subAccountOwnerLabel;

  // ── form modal (create/edit) ──
  protected readonly formOpen = signal(false);
  protected readonly formMode = signal<FormMode>('create');
  protected readonly formAccount = signal<SubAccount | null>(null);

  /** Tracks which row is currently being deleted, for inline button state. */
  protected readonly deletingId = signal<number | null>(null);

  // ── voucher modal ──
  protected readonly voucherOpen = signal(false);
  protected readonly voucherAccount = signal<SubAccount | null>(null);
  protected readonly treasuriesLookup = signal<TreasuryLookupItem[]>([]);
  protected readonly repsLookup = signal<LookupItem[]>([]);
  /** The form offers "الإدارة" as its empty choice, so drop the id-0 entry. */
  protected readonly formRepsLookup = computed(() =>
    this.repsLookup().filter((r) => r.id !== 0),
  );

  // ── statement modal ──
  protected readonly statementOpen = signal(false);
  protected readonly statementAccount = signal<SubAccount | null>(null);

  // ── transfer modal ──
  protected readonly transferOpen = signal(false);
  protected readonly accountOptions = signal<SearchableSelectOption[]>([]);

  // ── derived ──
  private readonly search = computed(() => this.searchTerm().trim());

  protected readonly hasFilters = computed(
    () => this.search().length > 0 || this.representativeId() != null,
  );

  /** The pinned group, in the current sort order. */
  private readonly pinnedSorted = computed(() =>
    sortPinnedAccounts(this.pinnedRows(), this.sort()),
  );

  /** Pinned group on top of every page, then the server page minus anything pinned. */
  protected readonly accounts = computed(() => {
    const pinned = this.pins.ids();
    const rest = this.pageRows().filter((a) => !pinned.has(a.id));
    return [...this.pinnedSorted(), ...rest];
  });

  protected readonly pageBalance = computed(() =>
    this.accounts().reduce((s, a) => s + (a.balance ?? 0), 0),
  );

  private readonly query = computed<SubAccountsQuery>(() => ({
    search: this.search(),
    representativeId: this.representativeId(),
    sort: this.sort(),
    pageIndex: this.pageIndex(),
    pageSize: this.pageSize(),
  }));

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private listSub: Subscription | null = null;
  private pinnedSub: Subscription | null = null;

  constructor() {
    // Server page — refetch (debounced) on any filter / sort / paging change.
    effect(() => {
      const query = this.query();
      untracked(() => {
        if (this.debounceTimer) clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => this.fetch(query, false), REFETCH_DEBOUNCE_MS);
      });
    });

    // Pinned group — reload whenever the pin set changes.
    effect(() => {
      const ids = [...this.pins.ids()];
      untracked(() => this.loadPinned(ids));
    });

    // Mirror the filters into the URL (replace — no history entry per keystroke).
    effect(() => {
      const queryParams = {
        [QP.search]: this.search() || null,
        [QP.representativeId]: this.representativeId(),
        [QP.sort]: this.sort() === 'newest' ? null : this.sort(),
      };
      untracked(() =>
        this.router.navigate([], {
          relativeTo: this.route,
          queryParams,
          queryParamsHandling: 'merge',
          replaceUrl: true,
        }),
      );
    });

    inject(DestroyRef).onDestroy(() => {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.listSub?.unsubscribe();
      this.pinnedSub?.unsubscribe();
    });

    // Any sub-account write (here or in another tab) refreshes the list.
    onInvalidate(this.cache, 'sub-account', () => this.refresh());

    this.treasuryService.lookup().subscribe({
      next: (items) => this.treasuriesLookup.set(items),
      error: () => {},
    });

    this.repsService.lookup(true).subscribe({
      next: (items) => this.repsLookup.set(items),
      error: () => {},
    });
  }

  // ─────────── data ───────────

  private fetch(query: SubAccountsQuery, force: boolean): void {
    this.listSub?.unsubscribe();
    this.loading.set(true);
    const stream$ = force ? this.service.refresh(query) : this.service.list(query);

    this.listSub = stream$.subscribe({
      next: (page) => {
        this.pageRows.set(page?.data ?? []);
        this.count.set(page?.count ?? 0);
        this.totalPages.set(page?.totalPages ?? 0);
        this.loading.set(false);
        this.clampPage();
      },
      error: (err: ApiError) => {
        this.pageRows.set([]);
        this.count.set(0);
        this.totalPages.set(0);
        this.loading.set(false);
        this.toast.error(err?.message || 'تعذّر تحميل الحسابات الفرعية');
      },
    });
  }

  /**
   * Fetches each pinned account by id. An id the server no longer knows (404)
   * was deleted — its pin is dropped; other errors keep the pin for next time.
   */
  private loadPinned(ids: readonly number[]): void {
    this.pinnedSub?.unsubscribe();
    if (ids.length === 0) {
      this.pinnedRows.set([]);
      return;
    }
    const one = (id: number): Observable<SubAccount | 'gone' | null> =>
      this.service.getById(id).pipe(
        catchError((err: ApiError) => of(err?.status === 404 ? ('gone' as const) : null)),
      );

    this.pinnedSub = forkJoin(ids.map(one))
      .pipe(map((results) => results.map((r, i) => ({ id: ids[i], r }))))
      .subscribe((results) => {
        const gone = new Set(results.filter((x) => x.r === 'gone').map((x) => x.id));
        if (gone.size) this.pins.prune(ids.filter((id) => !gone.has(id)));
        this.pinnedRows.set(
          results.map((x) => x.r).filter((r): r is SubAccount => !!r && r !== 'gone'),
        );
      });
  }

  protected refresh(): void {
    this.fetch(this.query(), true);
    this.loadPinned([...this.pins.ids()]);
  }

  // ─────────── filters / sort ───────────

  protected onSearch(value: string): void {
    this.searchTerm.set(value);
    this.resetPage();
  }

  protected onRepresentativeChange(value: string): void {
    this.representativeId.set(toRepresentativeId(value));
    this.resetPage();
  }

  protected clearFilters(): void {
    if (!this.hasFilters()) return;
    this.searchTerm.set('');
    this.representativeId.set(null);
    this.resetPage();
  }

  protected onSortChange(value: string): void {
    this.setSort(parseSubAccountSort(value));
  }

  protected toggleColumnSort(column: SubAccountSortColumn): void {
    this.setSort(nextColumnSort(column, this.sort()));
  }

  protected sortDirection(column: SubAccountSortColumn): 'asc' | 'desc' | null {
    return columnSortDirection(column, this.sort());
  }

  protected ariaSort(column: SubAccountSortColumn): 'ascending' | 'descending' | 'none' {
    const dir = this.sortDirection(column);
    return dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none';
  }

  private setSort(sort: SubAccountSort): void {
    if (sort === this.sort()) return;
    this.sort.set(sort);
    this.resetPage();
  }

  // ─────────── pins ───────────

  protected togglePin(account: SubAccount): void {
    const pinned = this.pins.toggle(account.id);
    this.toast.success(pinned ? `تم تثبيت "${account.name}" أعلى القائمة` : `تم إلغاء تثبيت "${account.name}"`);
  }

  // ─────────── paging ───────────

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

  /** Keeps the current page valid after the list shrank (e.g. a delete). */
  private clampPage(): void {
    const last = Math.max(1, this.totalPages());
    if (this.pageIndex() > last) this.pageIndex.set(last);
  }

  // ─────────── form modal ───────────

  protected openCreate(): void {
    this.formAccount.set(null);
    this.formMode.set('create');
    this.formOpen.set(true);
  }

  protected openEdit(account: SubAccount): void {
    this.formAccount.set(account);
    this.formMode.set('edit');
    this.formOpen.set(true);
  }

  protected closeForm(): void {
    this.formOpen.set(false);
  }

  protected onSaved(saved: SubAccount): void {
    const wasCreate = this.formMode() === 'create';
    this.formOpen.set(false);
    // Optimistic merge — the cache-invalidation refetch follows right after.
    if (wasCreate) {
      this.pageRows.update((list) => [saved, ...list]);
      this.count.update((c) => c + 1);
      this.resetPage();
    } else {
      this.patchAccount(saved.id, () => saved);
    }
  }

  // ─────────── delete ───────────

  protected async confirmDelete(account: SubAccount): Promise<void> {
    const ok = await this.dialog.confirm({
      title: 'حذف حساب فرعي',
      message: `هل أنت متأكد من حذف "${account.name}"؟ هذا الإجراء لا يمكن التراجع عنه.`,
      confirmText: 'حذف',
      cancelText: 'إلغاء',
      type: 'danger',
    });
    if (!ok) return;

    this.deletingId.set(account.id);
    this.service.delete(account.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        this.toast.success('تم حذف الحساب الفرعي بنجاح');
        if (this.pins.ids().has(account.id)) this.pins.toggle(account.id);
        this.pageRows.update((list) => list.filter((a) => a.id !== account.id));
      },
      error: (err: ApiError) => {
        this.deletingId.set(null);
        this.toast.error(err.message || 'تعذّر حذف الحساب الفرعي');
      },
    });
  }

  // ─────────── voucher modal ───────────

  protected openVoucher(account: SubAccount): void {
    this.voucherAccount.set(account);
    this.voucherOpen.set(true);
  }

  protected closeVoucher(): void {
    this.voucherOpen.set(false);
  }

  protected onVoucherSaved(voucher: SubAccountVoucher): void {
    // Instant optimistic update — the response carries `balanceAfter`, the
    // account's new running balance.
    this.patchAccount(voucher.subAccountId, (a) => ({ ...a, balance: voucher.balanceAfter }));
    this.voucherOpen.set(false);
  }

  // ─────────── statement modal ───────────

  protected openStatement(account: SubAccount): void {
    this.statementAccount.set(account);
    this.statementOpen.set(true);
  }

  protected closeStatement(): void {
    this.statementOpen.set(false);
  }

  // ─────────── transfer modal ───────────

  protected openTransfer(): void {
    if (this.accountOptions().length === 0) this.loadAccountOptions();
    this.transferOpen.set(true);
  }

  protected closeTransfer(): void {
    this.transferOpen.set(false);
  }

  protected onTransferSaved(_transfer: SubAccountTransfer): void {
    // Both balances moved server-side; refetch rather than guess the deltas.
    this.transferOpen.set(false);
    this.refresh();
  }

  // ─────────── internals ───────────

  private patchAccount(id: number, patch: (a: SubAccount) => SubAccount): void {
    const apply = (list: SubAccount[]) => list.map((a) => (a.id === id ? patch(a) : a));
    this.pageRows.update(apply);
    this.pinnedRows.update(apply);
  }

  private loadAccountOptions(): void {
    fetchAllPages((pageIndex, pageSize) =>
      this.service.list({ pageIndex, pageSize }),
    ).subscribe({
      next: (rows) =>
        this.accountOptions.set(
          rows.map((a) => ({ value: a.id, label: a.name, hint: a.phoneNumber })),
        ),
      error: () => this.accountOptions.set([]),
    });
  }
}

/** `"12"` → 12, `"0"` → 0 ("الإدارة"); empty or junk → null. */
function toRepresentativeId(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}
