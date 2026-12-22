import { SearchableSelectOption } from '../../../shared/components/searchable-select/searchable-select.component';
import { TreasuryLookupItem } from '../models/treasury-lookup.model';

export const SHARED_TREASURY_LABEL = 'مشتركة';

/** Tolerates older/partial payloads so pickers never break on a missing field. */
export function normalizeTreasuryLookup(raw: Partial<TreasuryLookupItem>): TreasuryLookupItem {
  return {
    id: Number(raw.id),
    name: raw.name ?? '',
    type: raw.type ?? '',
    sharedWithAllRepresentatives: raw.sharedWithAllRepresentatives === true,
    representativeId: raw.representativeId ?? null,
    allowsManualOperations: raw.allowsManualOperations !== false,
  };
}

/** Plain-text label for native `<option>`s: "خزنة — مشتركة" for shared treasuries. */
export function treasuryLabel(t: Pick<TreasuryLookupItem, 'name'> & Partial<TreasuryLookupItem>): string {
  return t.sharedWithAllRepresentatives ? `${t.name} — ${SHARED_TREASURY_LABEL}` : t.name;
}

/** Searchable-select option; shared treasuries carry the "مشتركة" hint. */
export function toTreasuryOption(t: TreasuryLookupItem): SearchableSelectOption {
  return {
    value: t.id,
    label: t.name,
    hint: t.sharedWithAllRepresentatives ? SHARED_TREASURY_LABEL : undefined,
  };
}
