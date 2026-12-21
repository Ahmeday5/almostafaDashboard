export type MessageStatus = 'pending' | 'sent' | 'failed';

export interface WhatsAppMessage {
  id: string;
  customerName: string;
  phone: string;
  amount: number;
  dueDate: string;
  status: MessageStatus;
  sentAt: string | null;
}

export interface MessageTemplate {
  id: string;
  name: string;
  trigger: string;
  isActive: boolean;
  title: string;
  body: string;
}

/** A client with overdue installments — sourced from `GET /dashboard/clients?onlyOverdue=true`. */
export interface LateCustomer {
  id: number;
  customerName: string;
  phone: string;
  /** Sum of overdue installment amounts across all of the client's contracts. */
  amount: number;
  overdueCount: number;
  /** Days the oldest overdue installment is late (server-computed, as of today). */
  delayDays: number;
  /** Due date of the oldest overdue installment (ISO), `null` when unknown. */
  oldestDueDate: string | null;
  selected: boolean;
  /** WhatsApp chat already opened for this client in the current session. */
  sent: boolean;
}

/** Session-only record of chats opened from this screen (no server-side log in this API). */
export interface MessageLogEntry {
  id: number;
  customerName: string;
  type: string;
  time: string;
}
