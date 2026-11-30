import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';

import { DialogService } from '../../../core/services/dialog.service';
import { PdfTooLargeError } from '../../../core/services/pdf-export.service';
import { ToastService } from '../../../core/services/toast.service';
import { PendingWhatsappShare, reserveWhatsappShare } from '../../utils/whatsapp-share.util';

const PDF_MIME = 'application/pdf';

/**
 * "Share on WhatsApp" for a generated PDF document, entirely client-side.
 *
 * - Phones / tablets (Web Share with files): the OS share sheet opens with the
 *   PDF attached — the user taps WhatsApp and picks the chat.
 * - Desktop: the PDF is downloaded and the recipient's WhatsApp chat opens
 *   with the caption pre-filled, ready for the file to be attached.
 *
 *   <app-whatsapp-share-button
 *     [pdf]="buildStatementPdf"
 *     [fileName]="'كشف-حساب-' + name"
 *     [caption]="caption()"
 *     [phone]="phone" />
 */
@Component({
  selector: 'app-whatsapp-share-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="btn btn-wa d-inline-flex align-items-center gap-1"
      [class.btn-sm]="small()"
      [disabled]="busy() || disabled()"
      [attr.aria-busy]="busy()"
      [title]="tooltip()"
      (click)="share()"
    >
      @if (busy()) {
        <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
        <span>جاري تجهيز الملف…</span>
      } @else {
        <i class="fa-brands fa-whatsapp" aria-hidden="true"></i>
        <span>{{ label() }}</span>
      }
    </button>
  `,
})
export class WhatsappShareButtonComponent {
  /** Produces the PDF as raw base64. Called on click. */
  readonly pdf = input.required<() => Promise<string>>();
  /** `.pdf` is appended when missing. */
  readonly fileName = input.required<string>();
  readonly caption = input<string>('');
  /** Opens this chat directly on desktop; empty = the user picks the chat. */
  readonly phone = input<string | null | undefined>(null);
  readonly disabled = input(false);
  readonly small = input(true);
  readonly label = input('واتساب PDF');

  private readonly toast = inject(ToastService);
  private readonly dialog = inject(DialogService);

  protected readonly busy = signal(false);

  protected readonly tooltip = computed(() => {
    const phone = this.phone()?.trim();
    return phone ? `مشاركة الكشف كملف PDF على واتساب (${phone})` : 'مشاركة الكشف كملف PDF على واتساب';
  });

  protected async share(): Promise<void> {
    if (this.busy() || this.disabled()) return;

    const native = canShareFiles();
    // Desktop: open the chat tab now, while the click still counts as a user
    // gesture — after the async PDF build, popup blockers would refuse it.
    const pending: PendingWhatsappShare | null = native ? null : reserveWhatsappShare(this.phone());

    this.busy.set(true);
    try {
      const file = toPdfFile(await this.pdf()(), this.fileName());
      if (native) {
        await this.shareNatively(file);
      } else {
        downloadFile(file);
        pending!.send(this.desktopMessage());
        this.toast.info('تم تنزيل ملف PDF — أرفقه في محادثة واتساب التي فُتحت.', { duration: 7000 });
      }
    } catch (err) {
      pending?.cancel();
      if (isAbort(err)) return; // the user closed the share sheet
      this.toast.error(
        err instanceof PdfTooLargeError ? err.message : 'تعذّر تجهيز ملف PDF للمشاركة — حاول مرة أخرى',
      );
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * `navigator.share` needs a fresh user gesture; a long PDF build can outlive
   * it (NotAllowedError) — then one confirmation click re-arms it.
   */
  private async shareNatively(file: File): Promise<void> {
    const data: ShareData = { files: [file], title: file.name };
    const caption = this.caption().trim();
    if (caption) data.text = caption;

    try {
      await navigator.share(data);
    } catch (err) {
      if (!(err instanceof DOMException) || err.name !== 'NotAllowedError') throw err;
      const ok = await this.dialog.confirm({
        title: 'مشاركة عبر واتساب',
        message: 'ملف PDF جاهز. اضغط "مشاركة" ثم اختر واتساب.',
        confirmText: 'مشاركة',
        cancelText: 'إلغاء',
        type: 'info',
      });
      if (ok) await navigator.share(data);
    }
  }

  private desktopMessage(): string {
    const caption = this.caption().trim();
    const hint = '📎 مرفق: ملف PDF بكشف الحساب.';
    return caption ? `${caption}\n\n${hint}` : hint;
  }
}

// ─────────── helpers ───────────

function canShareFiles(): boolean {
  if (typeof navigator === 'undefined' || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([''], 'probe.pdf', { type: PDF_MIME })] });
  } catch {
    return false;
  }
}

function toPdfFile(base64: string, rawName: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], normalizeFileName(rawName), { type: PDF_MIME });
}

/** Strips characters OS / WhatsApp file names choke on and ensures `.pdf`. */
function normalizeFileName(raw: string): string {
  const base = raw.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-') || 'document';
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}
