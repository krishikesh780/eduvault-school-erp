// One money formatter for the whole app. Currency is a platform setting
// (`billing_settings.currency`), never a hardcoded rupee sign in a component.
let activeCode = 'INR';

const SYMBOLS = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', AUD: 'A$', CAD: 'C$', SGD: 'S$' };

export function setCurrency(code) {
  const next = String(code || '').trim().toUpperCase();
  if (next) activeCode = next;
}

export function currencyCode() {
  return activeCode;
}

export function currencySymbol(code) {
  const c = String(code || activeCode || 'INR').toUpperCase();
  return SYMBOLS[c] || `${c} `;
}

/** `value` is a plain number (major units). */
export function money(value, override) {
  const c = String(override || activeCode || 'INR').toUpperCase();
  const locale = c === 'INR' ? 'en-IN' : 'en-US';
  const amount = Number(value || 0);
  return `${currencySymbol(c)}${amount.toLocaleString(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export default money;
