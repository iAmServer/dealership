/**
 * North American numbers are stored as E.164 (+1XXXXXXXXXX) so lookups match
 * however the number was typed. Returns undefined for anything else.
 */
export function normalizePhone(phone: string): string | undefined {
  const digits = phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^\d{10}$/.test(digits) ? `+1${digits}` : undefined;
}

/** Emails are compared case-insensitively and stored lowercase. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
