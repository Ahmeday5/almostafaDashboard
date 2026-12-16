import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { toWhatsappPhone, whatsappShareUrl } from '../../utils/whatsapp-share.util';

/**
 * "Send on WhatsApp" as a plain `wa.me` click-to-chat link — opens the chat
 * with a pre-filled text message (no PDF). The number is normalised to the
 * international digits-only form; when it isn't a valid mobile number the chat
 * opens on the contact picker instead of a broken number.
 *
 *   <app-whatsapp-text-button [phone]="row.phone" [message]="buildMessage()" />
 */
@Component({
  selector: 'app-whatsapp-text-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="btn btn-wa d-inline-flex align-items-center gap-1"
      [class.btn-sm]="small()"
      [title]="tooltip()"
      (click)="open()"
    >
      <i class="fa-brands fa-whatsapp" aria-hidden="true"></i>
      <span>{{ label() }}</span>
    </button>
  `,
})
export class WhatsappTextButtonComponent {
  /** Opens this chat directly; empty / invalid = the user picks the chat. */
  readonly phone = input<string | null | undefined>(null);
  /** The pre-filled message body. */
  readonly message = input<string>('');
  readonly small = input(true);
  readonly label = input('واتساب');

  protected readonly tooltip = computed(() => {
    const phone = toWhatsappPhone(this.phone());
    return phone ? `إرسال رسالة واتساب (${phone})` : 'إرسال رسالة واتساب';
  });

  protected open(): void {
    const url = whatsappShareUrl(this.message(), this.phone());
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
