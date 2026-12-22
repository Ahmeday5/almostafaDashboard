import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { BalanceProfit, BalanceRepresentativeProfit } from '../../models/balance-check.model';
import { BalanceAmountPipe } from '../../pipes/balance-amount.pipe';

interface ProfitStep {
  readonly label: string;
  readonly hint: string;
  readonly amount: number;
  /** Bar width relative to the largest step, 0‒100. */
  readonly width: number;
}

/**
 * How the obligations-side profit figure is composed — the profits still
 * held: profits treasury + company profits + unpaid representative profits.
 */
@Component({
  selector: 'app-profit-breakdown',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BalanceAmountPipe],
  templateUrl: './profit-breakdown.component.html',
  styleUrl: './profit-breakdown.component.scss',
})
export class ProfitBreakdownComponent {
  readonly profit = input.required<BalanceProfit>();

  protected readonly steps = computed<readonly ProfitStep[]>(() => {
    const p = this.profit();
    const raw: Omit<ProfitStep, 'width'>[] = [
      { label: 'خزنة الأرباح', hint: 'حصة الشركة وحصة المساهمين التي لم تُسوَّ بعد', amount: p.profitsTreasury },
      { label: 'أرباح الشركة', hint: 'رصيد الشركة من الأرباح المسوّاة ولم يُسحب', amount: p.companyProfitsTreasury },
      { label: 'أرباح المناديب', hint: 'عمولات المناديب المستحقة ولم تُصرف', amount: p.representativesProfits },
    ];
    const max = Math.max(...raw.map((s) => Math.abs(s.amount)), 0);
    return raw.map((s) => ({
      ...s,
      width: max > 0 ? Math.max((Math.abs(s.amount) / max) * 100, s.amount ? 1.5 : 0) : 0,
    }));
  });

  protected readonly representatives = computed<readonly BalanceRepresentativeProfit[]>(
    () => this.profit().representatives,
  );
}
