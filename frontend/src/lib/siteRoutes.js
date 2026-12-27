// Public website URL namespaces — one readable prefix per industry category.
// `/tax/kumar-tax`, `/gym/iron-house`, `/school/dps-delhi` … The prefix is a
// marketing label only: the backend resolves a site by its globally unique slug,
// so adding a category needs no route or resolver change.
//
// The prefix is DERIVED (slugified from the category key) exactly the way the
// backend does it in `_public_prefix()`. Never reintroduce a hardcoded
// whitelist here: a category missing from the list silently broke the client
// dashboard preview (the iframe was bounced to `/dashboard`) and its public URL.
// `CATEGORY_PREFIXES` is only an override map for a deliberately different slug.

export const CATEGORY_PREFIXES = {
  school: 'school',
  coaching: 'coaching',
  university: 'university',
  digital_marketing: 'digital-marketing',
  real_estate: 'real-estate',
  pharmacy: 'pharmacy',
  pathology: 'pathology',
  tax: 'tax',
  it_consultancy: 'it-consultancy',
  gym: 'gym',
  hospital: 'hospital',
  factory: 'factory',
  local_service: 'local-service',
  pg: 'pg',
  food: 'food',
  professional: 'professional',
  local: 'local',
};

export const PUBLIC_PREFIXES = Array.from(new Set(Object.values(CATEGORY_PREFIXES)));

export const DEFAULT_PREFIX = 'school';

// Mirrors `_public_prefix()` in backend/app/api/v1/website.py.
function slugifyCategory(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * First path segments owned by the app itself. Anything here is never a public
 * site prefix (`/admin/…`, `/website-setup`, `/theme-preview/…`).
 * `pharmacy` and `school` are intentionally absent: they are also categories,
 * and the static routes win over the dynamic `/:sitePrefix/:slug` ones.
 */
const RESERVED_SEGMENTS = new Set([
  '__',
  'admin',
  'ai-website-builder',
  'api',
  'assets',
  'admissions',
  'attendance',
  'automation',
  'dashboard',
  'fees',
  'inquiries',
  'login',
  'module',
  'notices',
  'preview',
  'reset-password',
  'site',
  'staff',
  'students',
  'theme-preview',
  'uploads',
  'website',
  'website-setup',
  'website-themes',
]);

/** category key → URL prefix. Any category (even a future one) resolves. */
export function sitePrefix(category) {
  const raw = String(category || '').trim().toLowerCase();
  const key = raw.replace(/[-\s]+/g, '_');
  return CATEGORY_PREFIXES[key] || slugifyCategory(raw) || DEFAULT_PREFIX;
}

/** True when a path's first segment can be a public site prefix. */
export function isPublicPrefix(value) {
  const v = String(value || '').trim().toLowerCase();
  if (!v || RESERVED_SEGMENTS.has(v)) return false;
  return /^[a-z0-9][a-z0-9-]*$/.test(v);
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
