/** Shown in "الجهة" for movements on the company's own balance. */
export const COMPANY_ACCOUNT_LABEL = 'حساب الشركة';

/** Reference types the server posts against the company balance itself. */
const COMPANY_REFERENCE_TYPES: ReadonlySet<string> = new Set([
  'CompanyCapitalAdjustment',
  'CompanyProfitShare',
]);

/**
 * Display name of a voucher's / operation's counterparty. Company-balance
 * movements carry no party, so they are named as the company account.
 */
export function partyDisplayName(
  name: string | null | undefined,
  referenceType: string | null | undefined,
): string {
  if (name) return name;
  return referenceType && COMPANY_REFERENCE_TYPES.has(referenceType) ? COMPANY_ACCOUNT_LABEL : '—';
}
