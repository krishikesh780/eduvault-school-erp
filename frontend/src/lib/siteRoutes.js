// Public website URL namespaces — one readable prefix per industry category.
// `/tax/kumar-tax`, `/gym/iron-house`, `/school/dps-delhi` … The prefix is a
// marketing label only: the backend resolves a site by its globally unique slug,
// so adding a category needs no route or resolver change.

export const CATEGORY_PREFIXES = {
  school: 'school',
  coaching: 'coaching',
  university: 'university',
  digital_marketing: 'digital-marketing',
  real_estate: 'real-estate',
  pharmacy: 'pharmacy',
  pathology: 'pathology',
  tax: 'tax',
  gym: 'gym',
  hospital: 'hospital',
};

export const PUBLIC_PREFIXES = Array.from(new Set(Object.values(CATEGORY_PREFIXES)));

export const DEFAULT_PREFIX = 'school';

/** category key → URL prefix. Unknown categories fall back to `school`. */
export function sitePrefix(category) {
  const key = String(category || '')
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, '_');
  return CATEGORY_PREFIXES[key] || DEFAULT_PREFIX;
}

export function isPublicPrefix(value) {
  return PUBLIC_PREFIXES.includes(String(value || '').trim().toLowerCase());
}

/** `/tax/kumar-tax` — the canonical base of a public site (no trailing slash). */
export function siteBasePath(category, slug) {
  const s = String(slug || '').trim().toLowerCase();
  if (!s) return '';
  return `/${sitePrefix(category)}/${s}`;
}

/** One page of a public site: siteHref('tax', 'kumar-tax', '/about', '?preview_theme=…'). */
export function siteHref(category, slug, path = '', qs = '') {
  const base = siteBasePath(category, slug);
  if (!base) return path || '/';
  return `${base}${path}${qs}`;
}
