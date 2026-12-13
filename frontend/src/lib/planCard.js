import { currencySymbol } from './currency';

/**
 * One source for the plan card lines, price and badges.
 *
 * The backend already decided what a plan card says (`plans.plan_card`): it
 * merges the admin bullets with the enforced limits, dedupes them, drops copy
 * the limits do not back, and caps the list. Every surface therefore renders
 * `included_lines` / `excluded_lines` verbatim — no local re-derivation, no
 * "fallback to features", no quota math in the browser.
 */
export function cardLines(plan) {
  return {
    included: Array.isArray(plan?.included_lines) ? plan.included_lines : [],
    excluded: Array.isArray(plan?.excluded_lines) ? plan.excluded_lines : [],
  };
}

/** Draft previews from `POST /admin/billing/plans/preview` use the same keys. */
export function previewPlan(draft, preview) {
  return {
    ...draft,
    included_lines: preview?.included_lines || [],
    excluded_lines: preview?.excluded_lines || [],
    dropped_lines: preview?.dropped_lines || [],
    warnings: preview?.warnings || [],
    limits: preview?.limits || draft?.limits || {},
  };
}

export function cycleLabel(plan) {
  return String(plan?.billing_cycle_label || plan?.billing_cycle || 'monthly')
    .replace(/_/g, ' ')
    .toLowerCase();
}

/**
 * `{ value, unit, prefix, isFree, isCustom }` — the free tier reads "Free /
 * forever" (it is the signup contract), a quote plan reads "Custom", and every
 * paid plan shows its amount with the cycle it is billed on.
 */
export function priceView(plan) {
  const isCustom = Boolean(plan?.custom_price);
  const amount = Number(plan?.price ?? 0);
  if (isCustom || amount <= 0) {
    if (isCustom) return { value: 'Custom', unit: '', prefix: '', isCustom: true, isFree: false };
    return { value: 'Free', unit: 'forever', prefix: '', isCustom: false, isFree: true };
  }
  const locale = (plan?.currency || 'INR').toUpperCase() === 'INR' ? 'en-IN' : 'en-US';
  return {
    value: amount.toLocaleString(locale, { maximumFractionDigits: 0 }),
    unit: `/${cycleLabel(plan)}`,
    prefix: currencySymbol(plan?.currency),
    isCustom: false,
    isFree: false,
  };
}

/**
 * Badges are derived from the flags the plan row already carries, never from
 * a component-local list: the same plan shows "Most popular" on the landing
 * page and in the console, and only the console adds the Active/Hidden state.
 */
export function planBadges(plan, variant = 'public') {
  const badges = [];
  if (variant === 'admin') {
    badges.push({ id: 'state', label: plan?.is_active ? 'Active' : 'Hidden', tone: plan?.is_active ? 'active' : 'draft' });
  }
  if (plan?.is_featured) badges.push({ id: 'featured', label: 'Most popular', tone: 'featured' });
  if (variant === 'public' && priceView(plan).isFree) badges.push({ id: 'free', label: 'No card', tone: 'free' });
  return badges;
}

/** `4 of 8` style hint for compact surfaces that truncate the same list. */
export function visibleLines(lines, maxLines) {
  const list = Array.isArray(lines) ? lines : [];
  if (!maxLines || maxLines <= 0 || list.length <= maxLines) {
    return { lines: list, hidden: 0 };
  }
  return { lines: list.slice(0, maxLines), hidden: list.length - maxLines };
}
