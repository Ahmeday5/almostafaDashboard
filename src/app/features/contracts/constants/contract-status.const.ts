import { BadgeType } from '../../../shared/components/badge/badge.component';
import { ContractStatus } from '../models/contract.model';

/** Arabic label per contract status — the single source for every screen and printout. */
export const CONTRACT_STATUS_LABELS: Readonly<Record<ContractStatus, string>> = {
  Active: 'نشط',
  Completed: 'مكتمل',
  Defaulted: 'متعثر',
  Cancelled: 'ملغي',
};

export const CONTRACT_STATUS_BADGE: Readonly<Record<ContractStatus, BadgeType>> = {
  Active: 'info',
  Completed: 'ok',
  Defaulted: 'bad',
  Cancelled: 'warn',
};

/** Tolerates unknown server values: falls back to the raw status. */
export function contractStatusLabel(status: string | null | undefined): string {
  if (!status) return '—';
  return CONTRACT_STATUS_LABELS[status as ContractStatus] ?? status;
}

export function contractStatusBadge(status: string | null | undefined): BadgeType {
  return CONTRACT_STATUS_BADGE[status as ContractStatus] ?? 'info';
}
