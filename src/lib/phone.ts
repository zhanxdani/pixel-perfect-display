const PHONE_RE = /^\+?[\d\s()-]{7,24}$/;

/** Loose international phone check: allowed characters and 7–15 digits. */
export function isPhone(value: string) {
  const digits = value.replace(/\D/g, "").length;
  return PHONE_RE.test(value.trim()) && digits >= 7 && digits <= 15;
}
