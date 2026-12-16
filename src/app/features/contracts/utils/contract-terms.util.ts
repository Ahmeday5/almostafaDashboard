import { AbstractControl, FormGroup, Validators } from '@angular/forms';
import { Observable, catchError, map, of } from 'rxjs';

import { PaymentType } from '../constants/payment-type.const';
import { RepsService } from '../../reps/services/reps.service';

/**
 * Controls that only exist for an installment (آجل) contract. A cash contract
 * disables them — disabled controls are excluded from validation and from
 * `form.value`, and `buildContractTerms()` drops them from the payload.
 *
 * `downPayment` and `firstInstallmentDate` are NOT here: a cash contract may
 * now be paid in two parts (مدفوع الآن + باقي), so it carries `downPayment`
 * (= المدفوع) and an optional `firstInstallmentDate` (= تاريخ تحصيل الباقي).
 */
export const INSTALLMENT_ONLY_CONTROLS = [
  'profitRate',
  'installmentsCount',
  'installmentAmount',
  'isCustomInstallmentAmount',
  'paymentFrequency',
] as const;

/**
 * Enables / disables the installment-only controls for the chosen type.
 * `installmentAmount` stays under the form's own custom-amount toggle, so it
 * is left disabled here and the caller re-syncs it for آجل.
 *
 * `downPayment` and `firstInstallmentDate` are shared by both types and are
 * left untouched here — the cash branch of the form keeps using them for the
 * "المدفوع" / "تاريخ تحصيل الباقي" pair.
 */
export function applyPaymentTypeToForm(form: FormGroup, type: PaymentType): void {
  const cash = type === PaymentType.Cash;
  for (const name of INSTALLMENT_ONLY_CONTROLS) {
    const ctrl = form.get(name);
    if (!ctrl) continue;
    if (cash || name === 'installmentAmount') ctrl.disable({ emitEvent: false });
    else ctrl.enable({ emitEvent: false });
  }
  form.updateValueAndValidity();
}

/** `representativeCommissionPercent`: optional, 0..100. */
export const COMMISSION_PERCENT_VALIDATORS = [Validators.min(0), Validators.max(100)];

/** Empty input → `null` (= the representative's default rate). */
export function readCommissionPercent(ctrl: AbstractControl | null): number | null {
  const raw = ctrl?.value;
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** The representative's default commission rate, used to prefill the override. */
export function repDefaultCommission(reps: RepsService, repId: number | null): Observable<number | null> {
  if (!repId || repId <= 0) return of(null);
  return reps.getById(repId).pipe(
    map((r) => (Number.isFinite(Number(r?.profitRatePercent)) ? Number(r.profitRatePercent) : null)),
    catchError(() => of(null)),
  );
}

/** Local `yyyy-MM-dd` → ISO timestamp at local midday (no off-by-one-day in UTC). */
export function dateInputToIso(value: string | null | undefined): string {
  if (!value) return new Date().toISOString();
  const d = new Date(`${value}T12:00:00`);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}
