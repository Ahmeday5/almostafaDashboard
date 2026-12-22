import { LookupItem } from '../../../core/models/lookup.model';
import { TreasuryType } from '../enums/treasury-type.enum';

/**
 * One row of `GET /dashboard/treasuries/lookup` — the single source of truth
 * for every treasury picker.
 *
 * The server already scopes the list to the current user: admins get every
 * treasury; representatives get their own plus every active treasury marked
 * "تظهر لكل المناديب". The frontend must NOT filter it any further.
 */
export interface TreasuryLookupItem extends LookupItem {
  type: TreasuryType | string;
  /** Visible to (and usable by) every representative. */
  sharedWithAllRepresentatives: boolean;
  /** Owning representative of a sub-representative treasury; `null` otherwise. */
  representativeId: number | null;
  /** False for treasuries that reject manual vouchers (company / representative profits). */
  allowsManualOperations: boolean;
}
