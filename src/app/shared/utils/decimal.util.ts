import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { environment } from '../../../environments/environment';

/**
 * Fractional quantities / prices for line-item forms (purchase invoices).
 *
 * Quantities carry up to 3 decimals (e.g. 2.125 kg) and money up to 2.
 * Totals are computed on the raw values and rounded once — never truncated
 * to whole numbers — so the summary always matches what the server stores.
 */
export const QUANTITY_DECIMALS = 3;
export const MONEY_DECIMALS = 2;

/** `step` attributes for `<input type="number">`. */
export const QUANTITY_STEP = '0.001';
export const MONEY_STEP = '0.01';

/** Smallest positive quantity a line may carry. */
export const MIN_QUANTITY = 0.001;

/** Half-away-from-zero rounding that survives binary float noise (1.005 → 1.01). */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  // Exponent-string shifting avoids the `1.005 * 100 = 100.4999…` trap.
  // Values already printed in exponent form (1e-7) fall back to plain scaling.
  const shifted = Math.round(Number(`${Math.abs(value)}e${decimals}`));
  const result = Math.sign(value) * Number(`${shifted}e-${decimals}`);
  if (Number.isFinite(result)) return result || 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor || 0;
}

export const roundQuantity = (value: number): number => roundTo(value, QUANTITY_DECIMALS);
export const roundMoney = (value: number): number => roundTo(value, MONEY_DECIMALS);

/**
 * Parses user input into a number. Accepts Arabic-Indic digits and the
 * Arabic decimal separator so pasted values still work. Returns `null` for
 * empty / invalid input instead of coercing to `0`.
 */
export function parseDecimal(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  const text = String(raw)
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٫,]/g, '.');
  if (text === '') return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** `quantity × unitPrice − discount`, floored at zero, rounded to money precision. */
export function lineNet(quantity: unknown, unitPrice: unknown, discount: unknown): number {
  const gross = (parseDecimal(quantity) ?? 0) * (parseDecimal(unitPrice) ?? 0);
  return roundMoney(Math.max(0, gross - (parseDecimal(discount) ?? 0)));
}

/** Fails with `{ maxDecimals: { max } }` when the value has more fraction digits than allowed. */
export function maxDecimalsValidator(max: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = parseDecimal(control.value);
    if (value === null) return null;
    return roundTo(value, max) === value ? null : { maxDecimals: { max } };
  };
}

const QUANTITY_FORMAT = new Intl.NumberFormat('ar-EG', {
  maximumFractionDigits: QUANTITY_DECIMALS,
});

const MONEY_FORMAT = new Intl.NumberFormat('ar-EG', {
  maximumFractionDigits: MONEY_DECIMALS,
});

/** `2.5` → `٢٫٥` · `3` → `٣` — up to 3 decimals, trailing zeros dropped. */
export function formatQuantityAr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return QUANTITY_FORMAT.format(value);
}

/** `1234.5` → `١٬٢٣٤٫٥ ج.م` — keeps up to 2 decimals instead of rounding to an integer. */
export function formatPreciseCurrencyAr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${MONEY_FORMAT.format(roundMoney(value))} ${environment.currency}`;
}
