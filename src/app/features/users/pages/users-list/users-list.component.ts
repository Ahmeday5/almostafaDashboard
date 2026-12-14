import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { BadgeComponent } from '../../../../shared/components/badge/badge.component';
import { AppUsersService } from '../../services/app-users.service';
import { AppUser, RoleOption } from '../../models/app-user.model';
import { AppUserFormModalComponent } from '../../components/app-user-form-modal/app-user-form-modal.component';
import { FormMode } from '../../../../shared/models/form-mode.model';
import { DialogService } from '../../../../core/services/dialog.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AuthService } from '../../../../core/services/auth.service';
import { apiErrorToMessage } from '../../../../core/utils/api-error.util';
import { ApiError } from '../../../../core/models/api-response.model';
import { roleLabel } from '../../../../core/constants/user-roles.const';
import { BadgeType } from '../../../../shared/components/badge/badge.component';
import { PERMISSIONS } from '../../../../core/constants/permissions.const';
import { HasPermissionDirective } from '../../../../shared/directives/has-permission.directive';
import { RepsService } from '../../../reps/services/reps.service';
import { RepStatementModalComponent } from '../../../reps/components/rep-statement-modal/rep-statement-modal.component';

const ROLE_BADGE_MAP: Record<string, BadgeType> = {
  SuperAdmin: 'bad',
  Admin: 'bad',
  GeneralManager: 'purple',
  Supervisor: 'warn',
  Accountant: 'ok',
  Representative: 'teal',
  Client: 'info',
};

@Component({
  selector: 'app-users-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BadgeComponent,
    AppUserFormModalComponent,
    RepStatementModalComponent,
    HasPermissionDirective,
  ],
  templateUrl: './users-list.component.html',
  styleUrl: './users-list.component.scss',
})
export class UsersListComponent implements OnInit {
  private readonly service = inject(AppUsersService);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly reps = inject(RepsService);
  private readonly auth = inject(AuthService);

  protected readonly PERMS = PERMISSIONS;

  protected readonly users = signal<AppUser[]>([]);
  protected readonly loading = signal(false);
  protected readonly roles = signal<RoleOption[]>([]);

  // Form-modal state
  protected readonly modalOpen = signal(false);
  protected readonly modalMode = signal<FormMode>('create');
  protected readonly modalUser = signal<AppUser | null>(null);

  // Tracks which row is currently being deleted (for inline button-state).
  protected readonly deletingId = signal<string | null>(null);

  // Representative statement modal (shared with the reps page).
  protected readonly statementOpen = signal(false);
  protected readonly statementRepId = signal<number | null>(null);
  protected readonly statementRepName = signal('');
  /** Row whose representative profile is being resolved. */
  protected readonly resolvingStatementFor = signal<string | null>(null);

  protected readonly hasUsers = computed(() => this.users().length > 0);

  protected readonly isSuperAdmin = computed(() => this.auth.hasRole('SuperAdmin'));
  private readonly superAdminCount = computed(
    () => this.users().filter((u) => u.role === 'SuperAdmin').length,
  );

  /** Only a SuperAdmin may edit or delete a SuperAdmin account. */
  protected canManage(u: AppUser): boolean {
    return u.role !== 'SuperAdmin' || this.isSuperAdmin();
  }

  /** Same as `canManage`, plus the last SuperAdmin can never be deleted. */
  protected canDelete(u: AppUser): boolean {
    if (!this.canManage(u)) return false;
    return u.role !== 'SuperAdmin' || this.superAdminCount() > 1;
  }

  ngOnInit(): void {
    this.loadUsers();
    // Warm the roles cache so the form modal opens instantly.
    this.service.getRoles().subscribe({
      next: (rs) => this.roles.set(rs),
      error: () => {/* error already toasted by interceptor */},
    });
  }

  protected loadUsers(): void {
    this.loading.set(true);
    this.service.list().subscribe({
      next: (list) => {
        this.users.set(list);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  protected refreshUsers(): void {
    this.loading.set(true);
    this.service.refreshList().subscribe({
      next: (list) => {
        this.users.set(list);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  protected openCreate(): void {
    this.modalUser.set(null);
    this.modalMode.set('create');
    this.modalOpen.set(true);
  }

  protected openEdit(user: AppUser): void {
    this.modalUser.set(user);
    this.modalMode.set('edit');
    this.modalOpen.set(true);
  }

  protected openView(user: AppUser): void {
    this.modalUser.set(user);
    this.modalMode.set('view');
    this.modalOpen.set(true);
  }

  protected closeModal(): void {
    this.modalOpen.set(false);
  }

  protected onSaved(saved: AppUser): void {
    const wasCreate = this.modalMode() === 'create';
    this.users.update((list) =>
      wasCreate ? [saved, ...list] : list.map((u) => (u.id === saved.id ? saved : u)),
    );
    this.modalOpen.set(false);
  }

  protected async confirmDelete(user: AppUser): Promise<void> {
    const ok = await this.dialog.confirm({
      title: 'حذف مستخدم',
      message: `هل أنت متأكد من حذف "${user.email}"؟ هذا الإجراء لا يمكن التراجع عنه.`,
      confirmText: 'حذف',
      cancelText: 'إلغاء',
      type: 'danger',
    });
    if (!ok) return;

    this.deletingId.set(user.id);
    this.service.delete(user.id).subscribe({
      next: () => {
        this.users.update((list) => list.filter((u) => u.id !== user.id));
        this.deletingId.set(null);
        this.toast.success('تم حذف المستخدم بنجاح');
      },
      error: (_err: ApiError) => this.deletingId.set(null),
    });
  }

  protected isRepresentative(user: AppUser): boolean {
    return user.role === 'Representative';
  }

  /**
   * Users carry only the identity GUID, so the linked representative is
   * resolved first, then the same statement modal as the reps page opens.
   */
  protected openRepStatement(user: AppUser): void {
    if (this.resolvingStatementFor()) return;
    this.resolvingStatementFor.set(user.id);

    this.reps.findByAppUserId(user.id).subscribe({
      next: (rep) => {
        this.resolvingStatementFor.set(null);
        if (!rep) {
          this.toast.error('لا يوجد ملف مندوب مرتبط بهذا المستخدم');
          return;
        }
        this.statementRepId.set(rep.id);
        this.statementRepName.set(rep.fullName);
        this.statementOpen.set(true);
      },
      error: () => this.resolvingStatementFor.set(null),
    });
  }

  protected getRoleLabel(roleId: string): string {
    const fromCatalog = this.roles().find((r) => r.id === roleId)?.nameAr;
    return fromCatalog ?? roleLabel(roleId as never);
  }

  protected getRoleBadge(roleId: string): BadgeType {
    return ROLE_BADGE_MAP[roleId] ?? 'info';
  }

  // ─────────── impersonation ───────────

  /** Representative row currently being signed into. */
  protected readonly impersonatingId = signal<string | null>(null);

  /**
   * "دخول" is offered for representatives only, to holders of UserManagement,
   * and never from inside an impersonated session (the API rejects chaining).
   */
  protected canImpersonate(u: AppUser): boolean {
    return (
      this.isRepresentative(u) &&
      !this.auth.isImpersonating() &&
      this.auth.hasPermission(PERMISSIONS.userManagement)
    );
  }

  protected async confirmImpersonate(u: AppUser): Promise<void> {
    if (this.impersonatingId() !== null) return;
    const ok = await this.dialog.confirm({
      title: 'الدخول بحساب المندوب',
      message: `سيتم فتح النظام بحساب المندوب ${u.email} وصلاحياته. يمكنك الرجوع لحسابك في أي وقت.`,
      confirmText: 'دخول',
      cancelText: 'إلغاء',
      type: 'warning',
    });
    if (!ok) return;

    this.impersonatingId.set(u.id);
    // On success the app reboots on the home page as the representative.
    this.auth.startImpersonation(u.id).subscribe({
      error: (err: ApiError) => {
        this.impersonatingId.set(null);
        this.toast.error(apiErrorToMessage(err, 'تعذّر الدخول بحساب المندوب'));
      },
    });
  }

  protected initials(email: string): string {
    if (!email) return '?';
    const local = email.split('@')[0] || '';
    const parts = local.split(/[._-]/).filter(Boolean);
    const first = parts[0]?.[0] ?? local[0] ?? '?';
    const second = parts[1]?.[0] ?? '';
    return (first + second).toUpperCase();
  }
}
