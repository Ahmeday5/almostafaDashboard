import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { FormErrorComponent } from '../../../../shared/components/form-error/form-error.component';
import { PasswordInputComponent } from '../../../../shared/components/password-input/password-input.component';
import { ToastService } from '../../../../core/services/toast.service';
import { ApiError } from '../../../../core/models/api-response.model';
import { CustomersService } from '../../services/customers.service';
import {
  CreateClientPayload,
  CreatedClient,
  DashboardClient,
  UpdateClientPayload,
} from '../../models/dashboard-client.model';

/** Egyptian mobile: 010 / 011 / 012 / 015 + 8 digits. */
const EG_PHONE = /^01[0125][0-9]{8}$/;
/** Egyptian national id: exactly 14 digits. */
const EG_NATIONAL_ID = /^[0-9]{14}$/;

@Component({
  selector: 'app-client-form-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    ModalComponent,
    FormErrorComponent,
    PasswordInputComponent,
  ],
  templateUrl: './client-form-modal.component.html',
  styles: [`
    .cfm-photo {
      width: 72px;
      height: 72px;
      border-radius: 50%;
      overflow: hidden;
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--bs-secondary-bg, #eef1f6);
      color: var(--bs-secondary-color, #8a93a4);
      border: 1px solid var(--bs-border-color, #dce1ea);
    }
    .cfm-photo img { width: 100%; height: 100%; object-fit: cover; }
  `],
})
export class ClientFormModalComponent {
  // ── inputs ──
  readonly open = input.required<boolean>();
  /** When set, the modal switches to edit mode for that client. */
  readonly client = input<DashboardClient | null>(null);

  // ── outputs ──
  readonly closed = output<void>();
  readonly saved = output<CreatedClient>();

  // ── deps ──
  private readonly fb = inject(FormBuilder);
  private readonly service = inject(CustomersService);
  private readonly toast = inject(ToastService);

  // ── template-bound state ──
  protected readonly isEdit = computed(() => this.client() !== null);
  protected readonly submitting = signal(false);
  protected readonly loadingDetail = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly sameAsPhone = signal(true);

  // ── photo ──
  /** The file the user just picked (null = keep existing / none). */
  private readonly imageFile = signal<File | null>(null);
  /** Preview URL: an object URL for a freshly-picked file, else the server photo. */
  protected readonly imagePreview = signal<string | null>(null);
  /** Last object URL created, so we can revoke it and avoid a memory leak. */
  private objectUrl: string | null = null;
  /** The client's current server photo (edit mode), shown until replaced. */
  private existingImageUrl: string | null = null;

  // ── form ──
  protected readonly form = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(3)]],
    email: ['', [Validators.email]],
    // Optional — but must be a valid 14-digit id when provided.
    nationalId: ['', [Validators.pattern(EG_NATIONAL_ID)]],
    address: ['', [Validators.required, Validators.minLength(2)]],
    phoneNumber: ['', [Validators.required, Validators.pattern(EG_PHONE)]],
    whatsappNumber: ['', [Validators.required, Validators.pattern(EG_PHONE)]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  constructor() {
    effect(
      () => {
        if (!this.open()) return;
        this.serverError.set(null);
        this.submitting.set(false);

        const target = this.client();
        if (target) {
          this.enterEditMode(target);
        } else {
          this.enterCreateMode();
        }
      },
      { allowSignalWrites: true },
    );
  }

  // ─────────────── template handlers ───────────────

  protected onSameAsPhoneChange(checked: boolean): void {
    this.sameAsPhone.set(checked);
    this.applyWhatsappSync(checked);
  }

  protected onPhoneInput(value: string): void {
    if (this.sameAsPhone()) {
      this.form.controls.whatsappNumber.setValue(value);
    }
  }

  protected async pickContact(): Promise<void> {
    if (!('contacts' in navigator)) {
      this.toast.error('هذه الميزة تتطلب كروم على أندرويد مع HTTPS');
      return;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const contacts = await (navigator as any).contacts.select(['tel'], { multiple: false });
      const raw: string = contacts?.[0]?.tel?.[0] ?? '';
      if (!raw) return;
      const cleaned = raw.replace(/[\s\-().]/g, '');
      this.form.controls.phoneNumber.setValue(cleaned);
      this.form.controls.phoneNumber.markAsDirty();
      this.form.controls.phoneNumber.markAsTouched();
      this.onPhoneInput(cleaned);
    } catch {
      // User cancelled
    }
  }

  /** Handles the file input: validates it's an image, builds a preview. */
  protected onImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.toast.error('من فضلك اختر ملف صورة صالح');
      input.value = '';
      return;
    }
    // Guard against oversized uploads (5 MB).
    if (file.size > 5 * 1024 * 1024) {
      this.toast.error('حجم الصورة كبير جدًا (الحد الأقصى 5 ميجابايت)');
      input.value = '';
      return;
    }

    this.imageFile.set(file);
    this.setPreviewFromFile(file);
  }

  /** Clears a picked photo. In edit mode this reverts to the server photo. */
  protected removeImage(): void {
    this.imageFile.set(null);
    this.revokeObjectUrl();
    this.imagePreview.set(this.existingImageUrl);
  }

  protected onSubmit(): void {
    if (this.submitting() || this.loadingDetail()) return;

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.serverError.set(null);
    this.submitting.set(true);

    const target = this.client();
    const request$ = target
      ? this.service.updateClient(target.id, this.toUpdatePayload())
      : this.service.createClient(this.toCreatePayload());

    request$.subscribe({
      next: (client) => {
        this.submitting.set(false);
        this.toast.success(
          target
            ? `تم تعديل بيانات العميل "${client.fullName}" بنجاح`
            : `تم إضافة العميل "${client.fullName}" بنجاح`,
        );
        this.saved.emit(client);
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        this.serverError.set(
          err.message ||
            (target ? 'تعذّر تعديل بيانات العميل' : 'تعذّر إضافة العميل'),
        );
      },
    });
  }

  protected close(): void {
    if (this.submitting()) return;
    this.closed.emit();
  }

  protected isInvalid(field: keyof typeof this.form.controls): boolean {
    const ctrl = this.form.controls[field];
    return ctrl.invalid && (ctrl.dirty || ctrl.touched);
  }

  // ─────────────── internals ───────────────

  /** Create mode — blank form, password required, whatsapp synced to phone. */
  private enterCreateMode(): void {
    this.loadingDetail.set(false);
    this.sameAsPhone.set(true);
    this.setPasswordRequired(true);
    this.resetImage(null);
    this.form.reset({
      fullName: '',
      email: '',
      nationalId: '',
      address: '',
      phoneNumber: '',
      whatsappNumber: '',
      password: '',
    });
    this.applyWhatsappSync(true);
  }

  /**
   * Edit mode — pre-fills with what the list row already carries, then pulls
   * the full record (email / nationalId / whatsapp) from the server. Password
   * is not edited here, so its control is dropped from validation.
   */
  private enterEditMode(row: DashboardClient): void {
    this.setPasswordRequired(false);
    this.sameAsPhone.set(false);
    this.resetImage(row.imageUrl);
    this.form.controls.whatsappNumber.enable({ emitEvent: false });
    this.form.reset({
      fullName: row.fullName,
      email: '',
      nationalId: '',
      address: row.address,
      phoneNumber: row.phoneNumber,
      whatsappNumber: '',
      password: '',
    });

    this.loadingDetail.set(true);
    this.service.getClient(row.id).subscribe({
      next: (full) => {
        this.loadingDetail.set(false);
        this.form.patchValue({
          fullName: full.fullName,
          email: full.email ?? '',
          nationalId: full.nationalId ?? '',
          address: full.address,
          phoneNumber: full.phoneNumber,
          whatsappNumber: full.whatsappNumber ?? '',
        });
        // Refresh the existing-photo reference from the fuller record, but
        // don't clobber a photo the user may have already picked.
        this.existingImageUrl = full.imageUrl ?? null;
        if (!this.imageFile()) this.imagePreview.set(this.existingImageUrl);
        const synced =
          !!full.whatsappNumber && full.whatsappNumber === full.phoneNumber;
        this.sameAsPhone.set(synced);
        this.applyWhatsappSync(synced);
      },
      error: () => {
        // Degrade gracefully: keep the row-level pre-fill and let the user
        // complete the missing fields manually.
        this.loadingDetail.set(false);
      },
    });
  }

  private setPasswordRequired(required: boolean): void {
    const pwd = this.form.controls.password;
    if (required) {
      pwd.enable({ emitEvent: false });
      pwd.setValidators([Validators.required, Validators.minLength(6)]);
    } else {
      pwd.clearValidators();
      pwd.disable({ emitEvent: false });
    }
    pwd.updateValueAndValidity({ emitEvent: false });
  }

  /**
   * When "same as phone" is on, the whatsapp number mirrors the phone and
   * its own field is disabled (kept valid by copying the value across).
   */
  private applyWhatsappSync(sync: boolean): void {
    const wa = this.form.controls.whatsappNumber;
    if (sync) {
      wa.setValue(this.form.controls.phoneNumber.value);
      wa.disable({ emitEvent: false });
    } else {
      wa.enable({ emitEvent: false });
    }
  }

  private toCreatePayload(): CreateClientPayload {
    const raw = this.form.getRawValue();
    return {
      fullName: raw.fullName.trim(),
      email: raw.email.trim(),
      nationalId: raw.nationalId.trim(),
      address: raw.address.trim(),
      phoneNumber: raw.phoneNumber.trim(),
      whatsappNumber: this.resolvedWhatsapp(),
      password: raw.password,
      image: this.imageFile(),
    };
  }

  private toUpdatePayload(): UpdateClientPayload {
    const raw = this.form.getRawValue();
    return {
      fullName: raw.fullName.trim(),
      email: raw.email.trim(),
      nationalId: raw.nationalId.trim(),
      address: raw.address.trim(),
      phoneNumber: raw.phoneNumber.trim(),
      whatsappNumber: this.resolvedWhatsapp(),
      image: this.imageFile(),
    };
  }

  private resolvedWhatsapp(): string {
    const raw = this.form.getRawValue();
    return (this.sameAsPhone() ? raw.phoneNumber : raw.whatsappNumber).trim();
  }

  // ─────────────── photo helpers ───────────────

  /** Resets photo state for a fresh open: no picked file, show server photo. */
  private resetImage(existing: string | null): void {
    this.imageFile.set(null);
    this.revokeObjectUrl();
    this.existingImageUrl = existing;
    this.imagePreview.set(existing);
  }

  private setPreviewFromFile(file: File): void {
    this.revokeObjectUrl();
    this.objectUrl = URL.createObjectURL(file);
    this.imagePreview.set(this.objectUrl);
  }

  private revokeObjectUrl(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }
}
