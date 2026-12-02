// Dynamic academic year + session labels.
// Never hardcode a year on a public school website: the current year is read
// from the clock and the session is always current year → next year.

export const CURRENT_YEAR = new Date().getFullYear();

/** e.g. "2026–27" (en dash, two-digit end year). */
export function sessionRange(year = CURRENT_YEAR) {
  return `${year}–${String((year + 1) % 100).padStart(2, '0')}`;
}

/** School's saved session if set, otherwise the live current session. */
export function admissionSession(site) {
  const saved = (site?.admission_session || '').trim();
  return saved || sessionRange();
}

/** Copyright line year. */
export function copyrightYear() {
  return CURRENT_YEAR;
}
