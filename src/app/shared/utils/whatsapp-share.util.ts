const WHATSAPP_SHARE_URL = 'https://wa.me/';

/** Egypt — applied to local numbers written with a leading 0 (01xxxxxxxxx). */
const DEFAULT_COUNTRY_CODE = '20';

/**
 * Normalizes a stored phone number to the digits-only international form
 * WhatsApp expects (`01012345678` → `201012345678`). Returns `null` when the
 * input can't be a real mobile number, so callers fall back to the contact
 * picker instead of opening a broken chat.
 */
export function toWhatsappPhone(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = `${DEFAULT_COUNTRY_CODE}${digits.slice(1)}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

/**
 * Click-to-chat URL — WhatsApp opens with `text` pre-filled. With a valid
 * `phone` it opens that chat directly; otherwise the user picks the chat.
 */
export function whatsappShareUrl(text: string, phone?: string | null): string {
  const target = toWhatsappPhone(phone) ?? '';
  return `${WHATSAPP_SHARE_URL}${target}?text=${encodeURIComponent(text)}`;
}

/** A WhatsApp tab opened up-front for a message that is still being built. */
export interface PendingWhatsappShare {
  send(text: string): void;
  cancel(): void;
}

/**
 * Opens the share tab synchronously — call it inside the click handler, so
 * popup blockers allow it — and fills it in once the (async) message is ready.
 * Falls back to a fresh tab if the reserved one was blocked or closed.
 */
export function reserveWhatsappShare(phone?: string | null): PendingWhatsappShare {
  const win = window.open('', '_blank');
  if (win) win.opener = null;
  return {
    send(text: string): void {
      const url = whatsappShareUrl(text, phone);
      if (win && !win.closed) {
        win.location.href = url;
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    cancel(): void {
      win?.close();
    },
  };
}
