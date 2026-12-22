/**
 * Central Arabic translation layer for backend (English) messages.
 *
 * The API returns its `message` field in English ("Shareholder created
 * successfully.", "Cannot delete … because it is linked to …"). We never want
 * that English text to reach the user, but we also must NOT discard meaningful
 * errors (e.g. delete-constraint failures that explain *why* an action was
 * blocked). This module maps each known backend message to a clear Arabic
 * equivalent.
 *
 * Resolution order (see `translateApiMessage`):
 *   1. exact dictionary match (case-/period-insensitive)
 *   2. first matching regex pattern (covers parameterized messages)
 *   3. `null` — caller decides the fallback
 *
 * Adding a new mapping: drop the exact English string into `EXACT_MESSAGES`,
 * or add a `{ test, ar }` rule to `MESSAGE_PATTERNS` for anything dynamic.
 */

/** True when the string contains at least one Arabic letter. */
export function containsArabic(text: string): boolean {
  return /[؀-ۿ]/.test(text);
}

/**
 * Lowercase, collapse whitespace, strip surrounding quotes and trailing
 * punctuation, and fold collection indexes (`items[2]` → `items[]`) so one key
 * covers every line of a list.
 */
function normalize(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\[\d+\]/g, '[]')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/[.!]+$/g, '')
    .toLowerCase();
}

/**
 * Exact matches — keys are already `normalize()`d (lowercase, no trailing
 * period). Prefer these for fixed, unambiguous server strings.
 */
const EXACT_MESSAGES: Record<string, string> = {
  success: 'تمت العملية بنجاح',
  // CRUD — shareholders
  'shareholder created successfully': 'تمت إضافة المساهم بنجاح',
  'shareholder updated successfully': 'تم حفظ تعديلات المساهم',
  'shareholder deleted successfully': 'تم حذف المساهم بنجاح',
  // Auth
  'invalid credentials': 'بيانات الدخول غير صحيحة',
  'invalid email or password': 'بيانات الدخول غير صحيحة',
  unauthorized: 'يلزم تسجيل الدخول للمتابعة',
  forbidden: 'ليس لديك صلاحية للقيام بهذا الإجراء',
  // Voucher edit guard — the backend's own message is already correct and
  // specific (an edit-time rule, not a delete-constraint), but the generic
  // "مرتبط بـ" pattern below would otherwise rewrite it into the unrelated
  // delete-oriented `LINKED_RECORDS_AR` text. Pin it here so it always wins.
  'لا يمكن تعديل هذا السند لأنه مرتبط بعملية في النظام':
    'لا يمكن تعديل هذا السند لأنه مرتبط بعملية في النظام',
  // Direct contract — embedded supplier invoice (`supplierInvoice` validation).
  // Exact keys so the generic "is required"/"not found" patterns never win.
  'supplierinvoice.supplierid is required': 'اختر مورد فاتورة المشتريات.',
  "supplierinvoice.supplierid must match the contract's supplierid":
    'مورد فاتورة المشتريات يجب أن يطابق مورد العقد.',
  'supplierinvoice.paidamount cannot be negative': 'المبلغ المدفوع للمورد لا يمكن أن يكون سالبًا.',
  'supplierinvoice.treasuryid is required when paidamount is greater than 0':
    'اختر الخزنة التي يُصرف منها المبلغ المدفوع للمورد.',
  'supplierinvoice.treasuryid was not found': 'خزنة فاتورة المشتريات غير موجودة.',
  'supplierinvoice.paidamount cannot exceed the invoice net total':
    'المبلغ المدفوع للمورد لا يمكن أن يتجاوز صافي إجمالي الفاتورة.',
  'supplierinvoice.items[].productname is required': 'اسم الصنف مطلوب في كل بنود فاتورة المشتريات.',
  'supplierinvoice.items[].quantity must be greater than 0':
    'كمية كل صنف في فاتورة المشتريات يجب أن تكون أكبر من صفر.',
  'supplierinvoice.items[].unitprice cannot be negative':
    'سعر الوحدة في فاتورة المشتريات لا يمكن أن يكون سالبًا.',
  'supplierinvoice.items[].discountamount must be between 0 and the line total':
    'خصم الصنف في فاتورة المشتريات يجب أن يكون بين صفر وإجمالي الصنف.',
};

interface MessagePattern {
  readonly test: RegExp;
  /** Receives the regex match so dynamic fragments can be reused if needed. */
  readonly ar: (match: RegExpMatchArray) => string;
}

/**
 * Clear, actionable message for relational (foreign-key) constraint failures —
 * the backend can't tell us *which* records are linked, so we explain the cause
 * and the fix in plain Arabic instead of leaking "Foreign Key constraint".
 */
const LINKED_RECORDS_AR =
  'لا يمكن حذف هذا العنصر لارتباطه بسجلات أخرى في النظام. يجب حذف أو فكّ ارتباط هذه السجلات أولاً ثم إعادة المحاولة.';

/**
 * Regex rules for parameterized / family-of messages. Order matters — the
 * first match wins, so list the most specific rules first.
 */
const MESSAGE_PATTERNS: readonly MessagePattern[] = [
  // ── profits treasury (manual vouchers / transfers) — before the generic families ──
  {
    test: /CashTreasuryId\s+is\s+required/i,
    ar: () => 'اختر الخزنة النقدية لعملية خزنة الأرباح.',
  },
  { test: /cash\s+treasury\s+not\s+found/i, ar: () => 'الخزنة النقدية غير موجودة.' },
  {
    test: /cash\s+treasury\s+must\s+be\s+a\s+regular\s+treasury/i,
    ar: () => 'الخزنة النقدية يجب أن تكون خزنة عادية وليست خزنة أرباح.',
  },
  {
    test: /profits\s+treasury\s+voucher\s+stays\s+on\s+the\s+profits\s+treasury/i,
    ar: () => 'عملية خزنة الأرباح تظل على خزنة الأرباح — يمكنك تغيير الخزنة النقدية فقط.',
  },
  {
    test: /withdrawal\s+exceeds\s+the\s+available\s+balance\s+of\s+the\s+profits\s+treasury.*?Available:\s*(-?[\d,]+(?:\.\d+)?)/i,
    ar: (m) =>
      `مبلغ السحب يتجاوز المتاح في خزنة الأرباح (حصة الشركة غير المسواة). المتاح: ${m[1]} ج.م`,
  },
  {
    test: /profits\s+treasury\s+can\s+only\s+be\s+transferred\s+to\s+or\s+from\s+the\s+company\s+profits\s+treasury/i,
    ar: () => 'لا يمكن التحويل من أو إلى خزنة الأرباح إلا مع خزنة أرباح الشركة.',
  },
  {
    test: /amount\s+exceeds\s+the\s+available\s+balance\s+of\s+'([^']+)'.*?Available:\s*(-?[\d,]+(?:\.\d+)?)/i,
    ar: (m) => `المبلغ يتجاوز الرصيد المتاح في «${m[1]}». المتاح: ${m[2]} ج.م`,
  },

  // ── relational / delete constraints (keep the "linked records" meaning) ──
  // Duplicate-key first: it's a *unique* constraint (already-exists), not an FK.
  {
    test: /unique\s+(?:key\s+)?constraint|duplicate\s+(?:key|entry|value)/i,
    ar: () => 'لا يمكن الحفظ لوجود قيمة مكرّرة بالفعل في النظام.',
  },
  // Foreign-key / referential integrity — incl. the backend's mixed Arabic line
  // "… بسبب ارتباط البيانات (Foreign Key constraint)".
  {
    test: /foreign[\s_]*key|fk[\s_]*constraint|referential|integrity\s+constraint|\bconstraint\b|ارتباط\s+البيانات|مرتبط(?:ة)?\s+ب/i,
    ar: () => LINKED_RECORDS_AR,
  },
  {
    test: /cannot\s+(?:be\s+)?delet|can'?t\s+(?:be\s+)?delet|unable\s+to\s+delet/i,
    ar: () => LINKED_RECORDS_AR,
  },
  {
    test: /(?:is|are)\s+(?:linked|associated|related|referenced|connected|in\s+use)|\bhas\s+(?:related|associated|linked|existing|dependent)\b|still\s+(?:has|in\s+use|referenced)|in\s+use\s+by/i,
    ar: () => LINKED_RECORDS_AR,
  },

  // ── existence / duplication ──
  { test: /already\s+exist/i, ar: () => 'هذا العنصر موجود بالفعل' },
  { test: /\bnot\s+found\b/i, ar: () => 'العنصر المطلوب غير موجود' },
  { test: /does\s+not\s+exist/i, ar: () => 'العنصر المطلوب غير موجود' },

  // ── shareholder capital / profit capitalisation (more specific than the
  //    generic balance rules below, so they must come first) ──
  {
    test: /accrued\s+profit|مساهم.*أرباح\s+مستحق|cannot\s+delete.*accrued|has\s+(?:pending|unsettled|accrued)\s+profit/i,
    ar: () =>
      'لا يمكن حذف المساهم لوجود أرباح مستحقة غير مُسوَّاة. قم بتسوية أرباحه أو رسملتها أولاً.',
  },
  {
    test: /(?:amount|value).*exceed.*profit|exceed(?:s|ed)?\s+(?:the\s+)?available\s+profit|more\s+than\s+(?:the\s+)?available\s+profit|profit.*(?:is\s+)?(?:insufficient|not\s+enough)/i,
    ar: () => 'المبلغ يتجاوز الأرباح المتاحة لهذا المساهم.',
  },
  {
    test: /no\s+(?:accrued\s+)?profits?\s+to\s+capitaliz|nothing\s+to\s+capitaliz|capitaliz.*zero|zero.*capitaliz/i,
    ar: () => 'لا توجد أرباح مستحقة للترحيل حاليًا.',
  },
  {
    test: /(?:profits?|representative|delegate)\s+treasur(?:y|ies)|treasury\s+(?:type\s+)?(?:is\s+)?not\s+(?:allowed|permitted|valid)|cannot\s+(?:use|select)\s+(?:this\s+)?treasury/i,
    ar: () =>
      'لا يمكن استخدام هذه الخزينة في حركة رأس المال؛ اختر خزينة نقدية عادية (ليست خزينة أرباح أو خزينة مندوبين).',
  },

  // ── capital classifications ──
  {
    test: /classification.*(?:in\s+use|used|linked|has\s+(?:capital\s+)?transactions)|cannot\s+delete.*classification/i,
    ar: () => 'لا يمكن حذف التصنيف لأنه مستخدم في عمليات رأس مال.',
  },
  {
    test: /classification.*(?:already\s+exists|duplicate)|(?:already\s+exists|duplicate).*classification/i,
    ar: () => 'يوجد تصنيف بنفس الاسم بالفعل.',
  },
  {
    test: /(?:already\s+)?reconcil(?:ed|iation).*(?:already|before|done)|already\s+reconcil/i,
    ar: () => 'تمت المعالجة التاريخية لرصيد الشركة من قبل.',
  },

  // ── balances / amounts ──
  {
    test: /amount\s+exceeds\s+the\s+remaining\s+balance/i,
    ar: (match) => {
      const num = match[0].match(/[\d,]+\.?\d*/)?.[0];
      return num
        ? `المبلغ يتجاوز الرصيد المتبقي للفاتورة (${num} ج.م).`
        : 'المبلغ يتجاوز الرصيد المتبقي للفاتورة.';
    },
  },
  {
    test: /insufficient\s+(?:funds|balance)/i,
    ar: () => 'الرصيد غير كافٍ لإتمام العملية',
  },
  {
    test: /(?:balance|amount).*(?:exceed|not\s+enough|too\s+(?:low|small))/i,
    ar: () => 'المبلغ غير صالح أو يتجاوز الرصيد المتاح',
  },

  // ── auth ──
  { test: /invalid\s+(?:credential|password|email)/i, ar: () => 'بيانات الدخول غير صحيحة' },
  { test: /\b(?:un)?authoriz|not\s+authenticated/i, ar: () => 'يلزم تسجيل الدخول للمتابعة' },
  { test: /\bforbidden\b|access\s+denied|not\s+allowed|no\s+permission/i, ar: () => 'ليس لديك صلاحية للقيام بهذا الإجراء' },

  // ── generic validation ──
  { test: /\bis\s+required\b/i, ar: () => 'بعض الحقول المطلوبة غير مكتملة' },
  { test: /\b(?:invalid|bad)\s+(?:request|data|input|value)/i, ar: () => 'البيانات المُدخلة غير صحيحة' },
  { test: /validation\s+(?:failed|error)/i, ar: () => 'فشل التحقق من صحة البيانات' },

  // ── generic failure (catch-all for bare "Operation failed", "Request failed") ──
  {
    test: /operation\s+failed|request\s+failed|something\s+went\s+wrong|an?\s+error\s+occurred/i,
    ar: () => 'تعذّر إتمام العملية، يرجى المحاولة مرة أخرى.',
  },

  // ── CRUD success families (bonus — most success toasts use Arabic literals) ──
  { test: /\bcreated\s+successfully\b/i, ar: () => 'تمت الإضافة بنجاح' },
  { test: /\bupdated\s+successfully\b/i, ar: () => 'تم حفظ التعديلات بنجاح' },
  { test: /\bdeleted\s+successfully\b/i, ar: () => 'تم الحذف بنجاح' },
  { test: /\b(?:saved|completed|done)\s+successfully\b/i, ar: () => 'تمت العملية بنجاح' },
];

/**
 * Translate a backend message to Arabic.
 *
 * @returns the Arabic translation, or `null` when no mapping is known (the
 *          caller then falls back to a status-based generic).
 */
export function translateApiMessage(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const key = normalize(raw);
  if (!key) return null;

  const exact = EXACT_MESSAGES[key];
  if (exact) return exact;

  const trimmed = raw.trim();
  for (const { test, ar } of MESSAGE_PATTERNS) {
    const match = trimmed.match(test);
    if (match) return ar(match);
  }

  return null;
}

/**
 * User-facing Arabic text for a server success message: known strings are
 * translated, Arabic text is kept verbatim, anything else degrades to `fallback`.
 */
export function resolveApiMessage(
  raw: string | null | undefined,
  fallback: string,
): string {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  return (
    translateApiMessage(trimmed) ??
    (containsArabic(trimmed) ? trimmed : fallback)
  );
}
