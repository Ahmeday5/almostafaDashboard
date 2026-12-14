import { Pipe, PipeTransform } from '@angular/core';
import { formatPreciseCurrencyAr, formatQuantityAr } from '../utils/decimal.util';

/** Fractional quantity, up to 3 decimals: `2.125` → `٢٫١٢٥`. */
@Pipe({ name: 'quantityAr', standalone: true })
export class QuantityArPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return formatQuantityAr(value);
  }
}

/**
 * Currency with up to 2 decimals — for line items and invoice totals, where
 * `currencyAr`'s integer rounding would hide real piasters.
 */
@Pipe({ name: 'preciseCurrencyAr', standalone: true })
export class PreciseCurrencyArPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return formatPreciseCurrencyAr(value);
  }
}
