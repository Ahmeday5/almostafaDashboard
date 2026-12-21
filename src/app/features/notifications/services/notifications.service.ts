import { Injectable, inject } from '@angular/core';
import { Observable, of } from 'rxjs';
import { delay, map } from 'rxjs/operators';
import { asPaged, fetchAllPages } from '../../../core/utils/api-list.util';
import { CustomersService } from '../../customers/services/customers.service';
import { DashboardClient } from '../../customers/models/dashboard-client.model';
import { LateCustomer, MessageTemplate, WhatsAppMessage } from '../models/notification.model';

@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly customers = inject(CustomersService);

  getAll(): Observable<WhatsAppMessage[]> {
    return of([...MOCK_MESSAGES]).pipe(delay(200));
  }

  getTemplates(): Observable<MessageTemplate[]> {
    return of([...MOCK_TEMPLATES]).pipe(delay(100));
  }

  /** Every client with overdue installments, longest delay first (then highest amount). */
  getLateCustomers(): Observable<LateCustomer[]> {
    return fetchAllPages<DashboardClient>((pageIndex, pageSize) =>
      this.customers
        .refreshDashboard({ pageIndex, pageSize, onlyOverdue: true, includeCashOnly: true })
        .pipe(map((res) => asPaged<DashboardClient>(res?.clients))),
    ).pipe(
      map((clients) =>
        clients
          .filter((c) => c.overdueInstallmentsAmount > 0 || c.overdueInstallmentsCount > 0)
          .map((c) => ({
            id: c.id,
            customerName: c.fullName,
            phone: c.phoneNumber,
            amount: c.overdueInstallmentsAmount,
            overdueCount: c.overdueInstallmentsCount,
            delayDays: Math.max(0, Number(c.maxDelayDays ?? 0)),
            oldestDueDate: c.oldestOverdueDueDate ?? null,
            selected: true,
            sent: false,
          }))
          .sort((a, b) => b.delayDays - a.delayDays || b.amount - a.amount),
      ),
    );
  }

  sendOne(id: string): Observable<WhatsAppMessage> {
    const idx = MOCK_MESSAGES.findIndex((m) => m.id === id);
    if (idx !== -1) {
      MOCK_MESSAGES[idx] = { ...MOCK_MESSAGES[idx], status: 'sent', sentAt: new Date().toISOString() };
    }
    return of(MOCK_MESSAGES[idx]).pipe(delay(500));
  }

  sendAll(): Observable<WhatsAppMessage[]> {
    MOCK_MESSAGES = MOCK_MESSAGES.map((m) =>
      m.status !== 'sent' ? { ...m, status: 'sent' as const, sentAt: new Date().toISOString() } : m
    );
    return of([...MOCK_MESSAGES]).pipe(delay(800));
  }

  toggleTemplate(id: string): Observable<void> {
    const idx = MOCK_TEMPLATES.findIndex(t => t.id === id);
    if (idx !== -1) MOCK_TEMPLATES[idx] = { ...MOCK_TEMPLATES[idx], isActive: !MOCK_TEMPLATES[idx].isActive };
    return of(undefined).pipe(delay(200));
  }
}

let MOCK_MESSAGES: WhatsAppMessage[] = [
  { id: '1', customerName: 'خالد الزهراني', phone: '0551122334', amount: 1200, dueDate: '2025-03-01', status: 'pending', sentAt: null },
  { id: '2', customerName: 'سعد البقمي',    phone: '0561234567', amount: 800,  dueDate: '2025-03-15', status: 'pending', sentAt: null },
  { id: '3', customerName: 'منى الشهري',    phone: '0572345678', amount: 650,  dueDate: '2025-02-28', status: 'sent',    sentAt: '2025-04-01' },
  { id: '4', customerName: 'ريم العتيبي',   phone: '0583456789', amount: 950,  dueDate: '2025-04-01', status: 'failed',  sentAt: null },
  { id: '5', customerName: 'عمر الدوسري',   phone: '0594567890', amount: 1100, dueDate: '2025-03-20', status: 'pending', sentAt: null },
];

let MOCK_TEMPLATES: MessageTemplate[] = [
  {
    id: '1', name: 'تذكير قسط مستحق (قبل 3 أيام)', isActive: true,
    trigger: 'تُرسل تلقائياً قبل 3 أيام من الاستحقاق',
    title: 'المصطفى 📋',
    body: 'السلام عليكم {اسم_العميل}، نذكركم بأن قسطكم البالغ {مبلغ_القسط} ج.م مستحق في {تاريخ_القسط}. يرجى السداد في الموعد المحدد. شكراً لتعاملكم معنا.',
  },
  {
    id: '2', name: 'تنبيه تأخر الدفع (يوم التأخر)', isActive: true,
    trigger: 'تُرسل يوم استحقاق القسط إذا لم يُسدَّد',
    title: 'المصطفى ⚠️',
    body: 'السلام عليكم {اسم_العميل}، قسطكم البالغ {مبلغ_القسط} ج.م استحق اليوم ولم يتم السداد. يرجى التواصل معنا أو السداد فوراً لتجنب الرسوم الإضافية.',
  },
  {
    id: '3', name: 'إيصال استلام الدفعة', isActive: true,
    trigger: 'تُرسل فور تسجيل الدفعة',
    title: 'المصطفى ✅',
    body: 'شكراً {اسم_العميل}! تم استلام دفعتكم {مبلغ_المدفوع} ج.م بتاريخ {تاريخ_الدفع}. المتبقي على عقدكم: {الباقي} ج.م. نقدر ثقتكم بنا.',
  },
];
