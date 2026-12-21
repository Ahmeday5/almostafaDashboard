import {
  ChangeDetectionStrategy, Component, computed, inject, OnInit, signal,
} from '@angular/core';
import { finalize } from 'rxjs/operators';
import { CurrencyArPipe } from '../../../../shared/pipes/currency-ar.pipe';
import { DateArPipe } from '../../../../shared/pipes/date-ar.pipe';
import { ToastService } from '../../../../core/services/toast.service';
import { toWhatsappPhone, whatsappShareUrl } from '../../../../shared/utils/whatsapp-share.util';
import { NotificationsService } from '../../services/notifications.service';
import { LateCustomer, MessageLogEntry, MessageTemplate } from '../../models/notification.model';

type LateSort = 'delay' | 'amount';

/** Minimum-delay filter presets (days). `0` = every overdue client. */
const DELAY_FILTERS: readonly { value: number; label: string }[] = [
  { value: 0, label: 'الكل' },
  { value: 7, label: '7+ أيام' },
  { value: 30, label: '30+ يوم' },
  { value: 60, label: '60+ يوم' },
  { value: 90, label: '90+ يوم' },
];

/** Delay (days) from which a row is highlighted as critical. */
const CRITICAL_DELAY_DAYS = 30;

/**
 * This API has no server-side WhatsApp sender, so "bulk send" walks the
 * selection one chat at a time: each click opens the next client's wa.me
 * chat with the reminder pre-filled (one tab per user gesture — browsers
 * block several pop-ups from a single click).
 *
 * The sort/filter only shape the visible list; selection, counts and the
 * bulk walk all operate on what is visible, so "filter 30+ days → send"
 * reaches exactly those clients.
 */
@Component({
  selector: 'app-notifications-home',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyArPipe, DateArPipe],
  templateUrl: './notifications-home.component.html',
  styleUrl: './notifications-home.component.scss',
})
export class NotificationsHomeComponent implements OnInit {
  private readonly svc   = inject(NotificationsService);
  private readonly toast = inject(ToastService);

  protected readonly delayFilters = DELAY_FILTERS;
  protected readonly criticalDelayDays = CRITICAL_DELAY_DAYS;

  protected readonly templates      = signal<MessageTemplate[]>([]);
  protected readonly lateCustomers  = signal<LateCustomer[]>([]);
  protected readonly messageLog     = signal<MessageLogEntry[]>([]);
  protected readonly loadingLate    = signal(false);
  protected readonly sortBy         = signal<LateSort>('delay');
  protected readonly minDelayDays   = signal(0);

  /** Filtered by minimum delay, sorted by the chosen key (ties → the other key). */
  protected readonly visibleCustomers = computed(() => {
    const min = this.minDelayDays();
    const byDelay = this.sortBy() === 'delay';
    return this.lateCustomers()
      .filter(c => c.delayDays >= min)
      .sort((a, b) => byDelay
        ? b.delayDays - a.delayDays || b.amount - a.amount
        : b.amount - a.amount || b.delayDays - a.delayDays);
  });

  protected readonly selectedCount = computed(() =>
    this.visibleCustomers().filter(c => c.selected).length
  );

  /** Selected visible clients whose chat hasn't been opened yet, in table order. */
  private readonly pendingSelected = computed(() =>
    this.visibleCustomers().filter(c => c.selected && !c.sent)
  );

  protected readonly nextToSend = computed(() => this.pendingSelected()[0] ?? null);

  protected readonly sentSelectedCount = computed(() =>
    this.visibleCustomers().filter(c => c.selected && c.sent).length
  );

  protected readonly allSelected = computed(() => {
    const cs = this.visibleCustomers();
    return cs.length > 0 && cs.every(c => c.selected);
  });

  protected readonly totalLateAmount = computed(() =>
    this.visibleCustomers().reduce((s, c) => s + c.amount, 0)
  );

  protected readonly maxDelay = computed(() =>
    this.visibleCustomers().reduce((m, c) => Math.max(m, c.delayDays), 0)
  );

  ngOnInit(): void {
    this.svc.getTemplates().subscribe(t => this.templates.set(t));
    this.loadLateCustomers();
  }

  protected loadLateCustomers(): void {
    this.loadingLate.set(true);
    this.svc.getLateCustomers()
      .pipe(finalize(() => this.loadingLate.set(false)))
      .subscribe({
        next: c => this.lateCustomers.set(c),
        error: () => this.toast.error('تعذّر تحميل العملاء المتأخرين'),
      });
  }

  protected setSort(sort: LateSort): void {
    this.sortBy.set(sort);
  }

  protected setMinDelay(value: string | number): void {
    this.minDelayDays.set(Math.max(0, Number(value) || 0));
  }

  protected toggleTemplate(id: string): void {
    this.svc.toggleTemplate(id).subscribe(() => {
      this.templates.update(ts => ts.map(t => t.id === id ? { ...t, isActive: !t.isActive } : t));
    });
  }

  protected toggleCustomer(id: number): void {
    this.lateCustomers.update(cs =>
      cs.map(c => c.id === id ? { ...c, selected: !c.selected } : c)
    );
  }

  /** (De)selects the visible rows only — hidden rows keep their state. */
  protected toggleAll(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const visible = new Set(this.visibleCustomers().map(c => c.id));
    this.lateCustomers.update(cs => cs.map(c => visible.has(c.id) ? { ...c, selected: checked } : c));
  }

  protected hasValidPhone(c: LateCustomer): boolean {
    return toWhatsappPhone(c.phone) !== null;
  }

  protected delayLabel(days: number): string {
    if (days <= 0) return 'اليوم';
    if (days === 1) return 'يوم';
    if (days === 2) return 'يومان';
    return days <= 10 ? `${days} أيام` : `${days} يومًا`;
  }

  /** Opens the next pending selected client's chat. */
  protected sendNext(): void {
    const next = this.nextToSend();
    if (!next) {
      this.toast.warning(this.selectedCount() === 0 ? 'اختر عملاء أولاً' : 'تم فتح المحادثة لكل العملاء المختارين');
      return;
    }
    this.sendTo(next);
  }

  /** Opens one client's chat with the overdue reminder pre-filled. */
  protected sendTo(c: LateCustomer): void {
    if (!this.hasValidPhone(c)) {
      this.toast.error(`رقم هاتف ${c.customerName} غير صالح لواتساب`);
      this.markSent(c.id);
      return;
    }
    window.open(whatsappShareUrl(this.reminderText(c), c.phone), '_blank', 'noopener,noreferrer');
    this.markSent(c.id);
    this.messageLog.update(log => [
      { id: Date.now(), customerName: c.customerName, type: 'تنبيه تأخر', time: this.nowLabel() },
      ...log,
    ]);
  }

  /** Clears the "sent" marks so the selection can be walked again. */
  protected resetSent(): void {
    this.lateCustomers.update(cs => cs.map(c => ({ ...c, sent: false })));
  }

  private markSent(id: number): void {
    this.lateCustomers.update(cs => cs.map(c => c.id === id ? { ...c, sent: true } : c));
  }

  private reminderText(c: LateCustomer): string {
    const amount = new CurrencyArPipe().transform(c.amount);
    const count = c.overdueCount === 1 ? 'قسط متأخر' : `${c.overdueCount} أقساط متأخرة`;
    const lines = [
      `السلام عليكم ${c.customerName}،`,
      `نود تذكيركم بأن لديكم ${count} بإجمالي ${amount}.`,
    ];
    if (c.delayDays > 0) {
      const since = c.oldestDueDate ? ` (منذ ${new DateArPipe().transform(c.oldestDueDate)})` : '';
      lines.push(`مدة التأخير: ${this.delayLabel(c.delayDays)}${since}.`);
    }
    lines.push('يرجى السداد في أقرب وقت أو التواصل معنا. شكراً لتعاملكم معنا.');
    return lines.join('\n');
  }

  private nowLabel(): string {
    return new Date().toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
  }
}
