import { SubAccount, SubAccountSort } from '../models/sub-account.model';

/**
 * An account with no representative belongs to the company's management.
 * The API models that as `representativeId: null`; the UI names it.
 */
export const MANAGEMENT_LABEL = 'الإدارة';

/**
 * Picker value standing for "الإدارة" in the representative select. Never
 * sent: the payload omits `representativeId` for it (see the form modal).
 */
export const MANAGEMENT_OPTION_VALUE = 0;

/** Display name of an account's owner — the representative, else management. */
export function subAccountOwnerLabel(a: Pick<SubAccount, 'representativeName'>): string {
  return a.representativeName?.trim() || MANAGEMENT_LABEL;
}

/* ── Sorting (server-side, across all pages) ─────────────────────── */

export const SUB_ACCOUNT_SORT_OPTIONS: ReadonlyArray<{ value: SubAccountSort; label: string }> = [
  { value: 'newest', label: 'الأحدث' },
  { value: 'balanceDesc', label: 'الرصيد: الأعلى أولاً' },
  { value: 'balanceAsc', label: 'الرصيد: الأقل أولاً' },
  { value: 'nameAsc', label: 'الاسم: أ ← ي' },
  { value: 'nameDesc', label: 'الاسم: ي ← أ' },
];

const SORT_VALUES = new Set<string>(SUB_ACCOUNT_SORT_OPTIONS.map((o) => o.value));

/** Parses an untrusted value (e.g. a URL param) into a sort, else `newest`. */
export function parseSubAccountSort(value: string | null | undefined): SubAccountSort {
  return value && SORT_VALUES.has(value) ? (value as SubAccountSort) : 'newest';
}

/** Sortable table columns and the sort pair each header click cycles through. */
export type SubAccountSortColumn = 'name' | 'balance';

const COLUMN_SORTS: Readonly<Record<SubAccountSortColumn, readonly [SubAccountSort, SubAccountSort]>> = {
  name: ['nameAsc', 'nameDesc'],
  balance: ['balanceAsc', 'balanceDesc'],
};

/** Header click: first ascending, then toggles between ascending and descending. */
export function nextColumnSort(column: SubAccountSortColumn, current: SubAccountSort): SubAccountSort {
  const [asc, desc] = COLUMN_SORTS[column];
  return current === asc ? desc : asc;
}

/** Direction a column header shows for the active sort, or null when unsorted by it. */
export function columnSortDirection(
  column: SubAccountSortColumn,
  current: SubAccountSort,
): 'asc' | 'desc' | null {
  const [asc, desc] = COLUMN_SORTS[column];
  return current === asc ? 'asc' : current === desc ? 'desc' : null;
}

/* ── Pinned accounts ─────────────────────────────────────────────── */

const arabicCollator = new Intl.Collator('ar', { sensitivity: 'base', numeric: true });

const COMPARATORS: Readonly<Record<SubAccountSort, (a: SubAccount, b: SubAccount) => number>> = {
  newest: (a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id - a.id,
  balanceDesc: (a, b) => (b.balance ?? 0) - (a.balance ?? 0),
  balanceAsc: (a, b) => (a.balance ?? 0) - (b.balance ?? 0),
  nameAsc: (a, b) => arabicCollator.compare(a.name, b.name),
  nameDesc: (a, b) => arabicCollator.compare(b.name, a.name),
};

/**
 * Orders the pinned group by the list's current sort. Pinned accounts stay
 * visible on every page and under any search / representative filter — the
 * user pinned them precisely so they are always at hand.
 */
export function sortPinnedAccounts(rows: readonly SubAccount[], sort: SubAccountSort): SubAccount[] {
  return [...rows].sort(COMPARATORS[sort]);
}
