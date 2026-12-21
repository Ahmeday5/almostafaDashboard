import { Pipe, PipeTransform } from '@angular/core';
import { treasuryLabel } from '../../features/treasury/utils/treasury-lookup.util';
import { TreasuryLookupItem } from '../../features/treasury/models/treasury-lookup.model';

/** `{{ t | treasuryLabel }}` — treasury name, suffixed "— مشتركة" when shared with all representatives. */
@Pipe({ name: 'treasuryLabel', standalone: true, pure: true })
export class TreasuryLabelPipe implements PipeTransform {
  transform(t: (Pick<TreasuryLookupItem, 'name'> & Partial<TreasuryLookupItem>) | null | undefined): string {
    return t ? treasuryLabel(t) : '';
  }
}
