import { NavSection } from '../../layouts/admin/sidebar/sidebar.component';
import { PERMISSIONS } from './permissions.const';

/**
 * Sidebar layout. Each item carries `requiredAnyPermission` so the sidebar
 * can hide entries the current user can't act on.
 *
 *   - Read-heavy items use the `*.View` permission.
 *   - Action-heavy items (forms / mutations) include both `View` AND
 *     `FullAccess` so the entry shows for view-only roles too — the
 *     specific action buttons inside each page have their own gates.
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    label: 'عام',
    items: [
      {
        id: 'dashboard',
        label: 'لوحة التحكم',
        route: '/dashboard',
        icon: 'home',
        requiredAnyPermission: [PERMISSIONS.dashboardView],
      },
    ],
  },
  {
    label: 'المبيعات',
    items: [
      {
        id: 'contracts',
        label: 'المبيعات والعقود',
        route: '/contracts',
        icon: 'file-invoice',
        requiredAnyPermission: [PERMISSIONS.clientsView],
      },
      {
        id: 'customers',
        label: 'عملاء الأقساط',
        route: '/customers',
        badgeKey: 'overdueClients',
        badgeType: 'red',
        icon: 'users',
        requiredAnyPermission: [PERMISSIONS.clientsView],
      },
      {
        id: 'catalog',
        label: 'الكتالوج والطلبيات',
        route: '/catalog',
        badgeKey: 'pendingClientOrders',
        badgeType: 'amber',
        icon: 'box',
        requiredAnyPermission: [PERMISSIONS.clientsView],
      },
      {
        id: 'reps',
        label: 'المندوبون',
        route: '/reps',
        icon: 'user-tie',
        requiredAnyPermission: [PERMISSIONS.userManagement],
      },
      {
        id: 'my-account',
        label: 'كشف حسابي',
        route: '/my-account',
        icon: 'user-tie',
        // Role-exclusive: only a logged-in Representative sees this.
        requiredAnyRole: ['Representative'],
      },
    ],
  },
  {
    label: 'المشتريات',
    items: [
      {
        id: 'suppliers',
        label: 'الموردون',
        route: '/suppliers',
        icon: 'truck',
        requiredAnyPermission: [PERMISSIONS.suppliersView],
      },
      {
        id: 'invoices',
        label: 'فواتير المشتريات',
        route: '/invoices',
        icon: 'file-invoice',
        // Supplier-permission holders OR the Representative role — the two
        // gates are OR-ed by the sidebar.
        requiredAnyPermission: [PERMISSIONS.suppliersView],
        requiredAnyRole: ['Representative'],
      },
    ],
  },
  {
    label: 'المخزون',
    items: [
      {
        id: 'warehouse',
        label: 'المخازن',
        route: '/warehouse',
        icon: 'warehouse',
        requiredAnyPermission: [PERMISSIONS.warehousesView],
        // Safety net until every backend deployment issues Warehouses.View —
        // some sessions still carry neither the old nor the new key.
        requiredAnyRole: ['Representative'],
      },
      {
        id: 'products',
        label: 'المنتجات',
        route: '/products',
        icon: 'products',
        requiredAnyPermission: [PERMISSIONS.productsView],
        requiredAnyRole: ['Representative'],
      },
      {
        id: 'categories',
        label: 'فئات المنتجات',
        route: '/categories',
        icon: 'tag',
        requiredAnyPermission: [PERMISSIONS.productsView],
        requiredAnyRole: ['Representative'],
      },
      {
        id: 'inv-alerts',
        label: 'تنبيهات المخزون',
        route: '/warehouse/alerts',
        badgeKey: 'lowStockProducts',
        badgeType: 'amber',
        icon: 'warning',
        requiredAnyPermission: [PERMISSIONS.warehousesView],
        requiredAnyRole: ['Representative'],
      },
    ],
  },
  {
    label: 'المالية',
    items: [
      {
        id: 'treasury',
        label: 'الخزينة',
        route: '/treasury',
        icon: 'wallet',
        requiredAnyPermission: [PERMISSIONS.treasuryView],
      },
      {
        id: 'monthly-profits',
        label: 'شاشة الأرباح',
        route: '/treasury/monthly-profits',
        icon: 'trending-up',
        // Representatives see it too — the backend scopes them to their own data.
        requiredAnyPermission: [PERMISSIONS.treasuryView],
      },
      {
        id: 'sub-accounts',
        label: 'الحسابات الفرعية',
        route: '/treasury/sub-accounts',
        icon: 'sub-accounts',
        requiredAnyPermission: [
          PERMISSIONS.subAccountsView,
          PERMISSIONS.subAccountsFullAccess,
        ],
      },
      {
        id: 'vouchers',
        label: 'سندات القبض والصرف',
        route: '/vouchers',
        icon: 'receipt',
        requiredAnyPermission: [PERMISSIONS.treasuryView],
      },
      {
        id: 'expenses-revenues',
        label: 'مصروفات وإيرادات',
        route: '/expenses-revenues',
        icon: 'chart',
        requiredAnyPermission: [PERMISSIONS.treasuryView],
      },
      {
        id: 'trial-balance',
        label: 'ميزان المراجعة',
        route: '/trial-balance',
        icon: 'scale',
        // Admin-only report — the backend answers 403 to a Representative.
        hideForRoles: ['Representative'],
      },
      {
        id: 'shareholders',
        label: 'المساهمون',
        route: '/treasury/shareholders',
        icon: 'hand-coin',
        requiredAnyPermission: [PERMISSIONS.treasuryView],
        // Owners-only — never shown to a Representative.
        hideForRoles: ['Representative'],
      },
      {
        id: 'capital-classifications',
        label: 'تصنيفات رأس المال',
        route: '/treasury/capital-classifications',
        icon: 'hand-coin',
        requiredAnyPermission: [PERMISSIONS.treasuryView],
        hideForRoles: ['Representative'],
      },
    ],
  },
  {
    label: 'النظام',
    items: [
      {
        id: 'users',
        label: 'الصلاحيات والمستخدمون',
        route: '/users',
        icon: 'user-cog',
        requiredAnyPermission: [PERMISSIONS.userManagement],
      },
    ],
  },
];
