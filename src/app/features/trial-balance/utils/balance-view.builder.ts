import {
  TREASURY_TYPE_BADGE,
  TREASURY_TYPE_LABELS,
} from '../../treasury/constants/treasury-type-labels';
import { TreasuryType } from '../../treasury/enums/treasury-type.enum';
import { BalanceCheck } from '../models/balance-check.model';
import {
  BalanceDiagnostic,
  BalanceEntry,
  BalanceLine,
  BalanceSideView,
  BalanceView,
} from '../models/balance-view.model';
import { formatCount } from './balance-format.util';

export function buildBalanceView(dto: BalanceCheck): BalanceView {
  return {
    assets: buildAssets(dto),
    obligations: buildObligations(dto),
    difference: dto.difference,
    isBalanced: dto.isBalanced,
    diagnostics: dto.isBalanced ? [] : buildDiagnostics(dto),
  };
}

// ─────────────── sides ───────────────

function buildAssets(dto: BalanceCheck): BalanceSideView {
  const a = dto.assets;
  const total = a.total;
  const stockQty = a.warehouses.reduce((s, w) => s + w.quantity, 0);

  const lines: BalanceLine[] = [
    {
      kind: 'entries',
      key: 'treasuries',
      label: 'الخزائن',
      hint: 'أرصدة كل الخزائن النقدية والبنكية — بدون خزائن الأرباح',
      caption: `${formatCount(a.treasuries.length)} خزنة`,
      icon: 'wallet',
      amount: a.treasuriesTotal,
      share: share(a.treasuriesTotal, total),
      entries: {
        nameHeader: 'الخزنة',
        amountHeader: 'الرصيد',
        searchPlaceholder: 'ابحث باسم الخزنة…',
        emptyText: 'لا توجد خزائن.',
        rows: a.treasuries.map<BalanceEntry>((t) => ({
          id: t.id,
          name: t.name,
          amount: t.balance,
          tag: treasuryTag(t.type),
        })),
      },
    },
    {
      kind: 'receivables',
      key: 'receivables',
      label: 'المستحقات',
      hint: 'إجمالي الأقساط المستحقة على العملاء ولم تُسدَّد بعد',
      caption: `${formatCount(a.receivables.contractsCount)} عقد · ${formatCount(a.receivables.installmentsCount)} قسط`,
      icon: 'file-invoice',
      amount: a.receivables.amount,
      share: share(a.receivables.amount, total),
      receivables: a.receivables,
    },
    {
      kind: 'entries',
      key: 'inventory',
      label: 'المخازن',
      hint: 'قيمة البضاعة المتاحة في المخازن بسعر الشراء',
      caption: `${formatCount(a.warehouses.length)} مخزن · ${formatCount(stockQty)} قطعة`,
      icon: 'warehouse',
      amount: a.inventoryTotal,
      share: share(a.inventoryTotal, total),
      entries: {
        nameHeader: 'المخزن',
        metaHeader: 'الكمية',
        amountHeader: 'القيمة',
        searchPlaceholder: 'ابحث باسم المخزن…',
        emptyText: 'لا توجد مخازن.',
        rows: a.warehouses.map<BalanceEntry>((w) => ({
          id: w.id,
          name: w.name,
          amount: w.value,
          meta: w.quantity,
        })),
      },
    },
    {
      kind: 'entries',
      key: 'subAccounts',
      label: 'الحسابات الفرعية',
      hint: 'صافي أرصدة الحسابات الفرعية بعد طرح الأرصدة السالبة',
      caption: `${formatCount(a.subAccounts.length)} حساب`,
      icon: 'sub-accounts',
      amount: a.subAccountsTotal,
      share: share(a.subAccountsTotal, total),
      entries: {
        nameHeader: 'الحساب',
        amountHeader: 'الرصيد',
        searchPlaceholder: 'ابحث باسم الحساب…',
        emptyText: 'لا توجد حسابات فرعية.',
        rows: a.subAccounts.map<BalanceEntry>((s) => ({
          id: s.id,
          name: s.name,
          amount: s.balance,
          tag:
            s.representativeId !== null
              ? { text: 'تابع لمندوب', type: 'info' }
              : undefined,
        })),
      },
    },
  ];

  return {
    key: 'assets',
    title: 'الأصول',
    subtitle: 'ما تملكه الشركة من نقدية ومستحقات وبضاعة',
    total,
    lines,
  };
}

function buildObligations(dto: BalanceCheck): BalanceSideView {
  const o = dto.obligations;
  const total = o.total;
  const openInvoices = o.suppliers.reduce((s, x) => s + x.openInvoicesCount, 0);

  const lines: BalanceLine[] = [
    {
      kind: 'entries',
      key: 'shareholders',
      label: 'رأس مال الشركاء',
      hint: 'إجمالي مساهمات الشركاء في رأس المال — رصيد الشركة محسوب ضمن الأرباح الحالية',
      caption: `${formatCount(o.shareholders.length)} شريك`,
      icon: 'hand-coin',
      amount: o.shareholdersCapitalTotal,
      share: share(o.shareholdersCapitalTotal, total),
      entries: {
        nameHeader: 'الشريك',
        amountHeader: 'المساهمة',
        searchPlaceholder: 'ابحث باسم الشريك…',
        emptyText: 'لا يوجد شركاء.',
        rows: o.shareholders.map<BalanceEntry>((s) => ({
          id: s.id,
          name: s.name,
          amount: s.contributedAmount,
        })),
      },
    },
    {
      kind: 'profit',
      key: 'profit',
      label: 'الأرباح الحالية',
      hint: 'الأرباح الموجودة فعليًا ولم تُصرف بعد: خزنة الأرباح + أرباح الشركة + أرباح المناديب',
      caption: 'الباقي عند الإدارة والمناديب',
      icon: 'trending-up',
      amount: o.profit.totalProfit,
      share: share(o.profit.totalProfit, total),
      profit: o.profit,
    },
    {
      kind: 'plain',
      key: 'deferredProfit',
      label: 'الأرباح المؤجلة',
      hint:
        'ربح العقود الذي لم يُحصَّل بعد — الجزء المتضمَّن في الأقساط المتبقية من ربح العقد ' +
        'وعمولة المندوب، ويشمل خسارة أي بيع تحت التكلفة لم تتحملها الخزائن. ' +
        'الأقساط تظهر في الأصول بقيمتها الكاملة، لذلك يظهر ربحها غير المحقق هنا.',
      caption: 'ربح غير محصَّل في الأقساط المتبقية',
      icon: 'receipt',
      amount: o.deferredProfit,
      share: share(o.deferredProfit, total),
    },
    {
      kind: 'entries',
      key: 'suppliers',
      label: 'مستحقات الموردين',
      hint: 'المتبقي للموردين على الفواتير المفتوحة',
      caption:
        o.suppliers.length === 0
          ? 'لا توجد مستحقات'
          : `${formatCount(o.suppliers.length)} مورد · ${formatCount(openInvoices)} فاتورة`,
      icon: 'truck',
      amount: o.supplierPayablesTotal,
      share: share(o.supplierPayablesTotal, total),
      entries: {
        nameHeader: 'المورد',
        metaHeader: 'فواتير مفتوحة',
        amountHeader: 'المتبقي',
        searchPlaceholder: 'ابحث باسم المورد…',
        emptyText: 'لا توجد مستحقات للموردين.',
        rows: o.suppliers.map<BalanceEntry>((s) => ({
          id: s.id,
          name: s.name,
          amount: s.remaining,
          meta: s.openInvoicesCount,
        })),
      },
    },
  ];

  return {
    key: 'obligations',
    title: 'الالتزامات',
    subtitle: 'ما على الشركة من رأس مال وأرباح ومستحقات',
    total,
    lines,
  };
}

// ─────────────── diagnostics ───────────────

/**
 * Every structural gap (distributed profits, losses, unrealised margin) is
 * now booked on the obligations side, so any remaining difference points at
 * an inconsistent movement rather than a known accounting cause.
 */
function buildDiagnostics(_dto: BalanceCheck): BalanceDiagnostic[] {
  return [
    {
      tone: 'warn',
      title: 'فرق غير مفسَّر',
      text:
        'راجع آخر العمليات المسجلة (السندات، التحويلات، الفواتير، العقود) ' +
        'منذ آخر مرة كان فيها الميزان متوازنًا.',
    },
  ];
}

// ─────────────── helpers ───────────────

function share(amount: number, total: number): number {
  if (!(total > 0) || !(amount > 0)) return 0;
  return Math.min(100, (amount / total) * 100);
}

function treasuryTag(type: string): BalanceEntry['tag'] {
  const known = type as TreasuryType;
  const text = TREASURY_TYPE_LABELS[known];
  return text ? { text, type: TREASURY_TYPE_BADGE[known] } : undefined;
}
