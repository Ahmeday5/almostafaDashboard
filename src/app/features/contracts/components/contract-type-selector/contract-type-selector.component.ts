import { ChangeDetectionStrategy, Component, Optional, Self, input, signal } from '@angular/core';
import { ControlValueAccessor, NgControl } from '@angular/forms';

import { PAYMENT_TYPE_OPTIONS, PaymentType } from '../../constants/payment-type.const';

/**
 * Mandatory "نوع العقد" switch — كاش / آجل. A Reactive-Forms control
 * (`formControlName="paymentType"`) following the project CVA convention.
 */
@Component({
  selector: 'app-contract-type-selector',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cts" role="radiogroup" aria-label="نوع العقد" [class.cts--invalid]="invalid()">
      @for (opt of options; track opt.value) {
        <button
          type="button"
          role="radio"
          class="cts__opt"
          [class.cts__opt--active]="value() === opt.value"
          [attr.aria-checked]="value() === opt.value"
          [disabled]="disabled() || locked()"
          (click)="select(opt.value)"
        >
          {{ opt.label }}
        </button>
      }
    </div>
  `,
  styles: [
    `
      .cts { display: inline-flex; gap: 4px; padding: 3px; border-radius: 10px; background: var(--bg2, #f1f3f5); }
      .cts--invalid { outline: 1px solid var(--re, #dc3545); }
      .cts__opt {
        min-width: 84px; padding: 6px 16px; border: 0; border-radius: 8px; background: transparent;
        font-size: 13px; font-weight: 600; color: var(--txt2, #495057); cursor: pointer;
      }
      .cts__opt--active { background: var(--bl, #2563eb); color: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, .15); }
      .cts__opt:disabled { cursor: not-allowed; opacity: .75; }
    `,
  ],
})
export class ContractTypeSelectorComponent implements ControlValueAccessor {
  /** Locks the choice (e.g. while editing an existing contract). */
  readonly locked = input(false);

  protected readonly options = PAYMENT_TYPE_OPTIONS;
  protected readonly value = signal<PaymentType | null>(null);
  protected readonly disabled = signal(false);

  private onChange: (v: PaymentType) => void = () => {};
  private onTouched: () => void = () => {};

  constructor(@Self() @Optional() private readonly ngControl: NgControl) {
    if (this.ngControl) this.ngControl.valueAccessor = this;
  }

  protected invalid(): boolean {
    const c = this.ngControl?.control;
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  protected select(v: PaymentType): void {
    if (this.value() === v) return;
    this.value.set(v);
    this.onChange(v);
    this.onTouched();
  }

  writeValue(v: PaymentType | null): void {
    this.value.set(v ?? null);
  }
  registerOnChange(fn: (v: PaymentType) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }
}
