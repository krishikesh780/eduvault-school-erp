import { siteHref } from './siteRoutes';

/**
 * One place that decides which URL a client dashboard may preview.
 *
 * The public site route only serves *published* sites. Building an iframe src
 * straight from `site.public_path` therefore rendered the public "Website Not
 * Found" page for every draft tenant (and pointed at a slug that does not even
 * exist for tenants with no site row yet).
 *
 * Resolution order:
 *   1. Own site, published      -> public path
 *   2. Own site, still a draft  -> public path + signed owner token
 *   3. No site yet              -> a published demo site (theme preview only)
 *   4. Nothing resolvable       -> '' so the caller renders its placeholder
 */

function withParams(path, params = {}) {
  const base = String(path || '').trim();
  if (!base) return '';
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '' || value === false) return;
    qs.set(key, String(value));
  });
  const query = qs.toString();
  if (!query) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${query}`;
}

/** True when the dashboard may load the tenant's own site (published or tokenized draft). */
export function canPreviewOwnSite(site, owner) {
  if (!site || site.exists === false) return false;
  if (!site.slug) return false;
  return Boolean(site.is_published) || Boolean(owner?.preview_token);
}

/**
 * URL for the tenant's own site preview.
 * @param {object} args
 * @param {object} args.site    `/website/me` payload (or `/website/me/site-content` website)
 * @param {object} args.owner   `/website/me/preview` payload
 * @param {string} args.themeId design to preview
 * @param {boolean} args.own    send `own=1` (keep my content while previewing a design)
 */
export function ownPreviewUrl({ site, owner, themeId = '', own = false, cacheBust = '' }) {
  if (!canPreviewOwnSite(site, owner)) return '';
  const base = owner?.preview_path || site.public_path || '';
  return withParams(base, {
    preview_theme: themeId,
    own: own ? '1' : '',
    // A published site needs no token; a draft does.
    preview_token: site.is_published ? '' : owner?.preview_token,
    _v: cacheBust,
  });
}

/**
 * Preview URL for a tenant that does not own a site yet: a published demo site.
 * Returns '' when no demo slug exists, so a 404 page is never requested.
 */
export function demoPreviewUrl({ demoSlug, category, themeId = '', cacheBust = '' }) {
  const slug = String(demoSlug || '').trim();
  if (!slug) return '';
  const base = siteHref(category, slug);
  if (!base || base === '/') return '';
  return withParams(base, { preview_theme: themeId, _v: cacheBust });
}

/**
 * The single resolver both preview surfaces call. Never returns a URL that the
 * public route would answer with 404 unless the tenant's own site is published.
 */
export function resolvePreviewUrl({ site, owner, demoSlug, category, themeId = '', own = false, cacheBust = '' }) {
  if (canPreviewOwnSite(site, owner)) {
    return ownPreviewUrl({ site, owner, themeId, own, cacheBust });
  }
  return demoPreviewUrl({ demoSlug, category: site?.category || category, themeId, cacheBust });
}
