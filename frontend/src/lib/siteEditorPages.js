// One source of truth for "which pages does this site have?".
//
// The editor used to guess: the console listed a fixed tab set, the in-frame
// panel only saw whatever page the iframe happened to render, and custom pages
// lived in a separate list. Every surface (host pill, in-frame panel, console
// tabs) now reads this registry, which is built from the same navbar the
// visitor sees — so a page that exists in the menu always exists in the editor.
import { getSitePages } from './sitePages';

/** Home is always page id `home`; the URL segment is the page id everywhere else. */
export const HOME_PAGE = 'home';
/** Themed single-page layouts (AI design spec) scroll to a section, they do not route. */
function splitLink(to) {
  const raw = String(to || '').trim();
  if (!raw || /^[a-z]+:/i.test(raw)) return null; // http:, mailto:, tel:
  if (raw.startsWith('//')) return null;
  const hashAt = raw.indexOf('#');
  if (hashAt >= 0) {
    const anchor = raw.slice(hashAt + 1).split('?')[0];
    if (!anchor) return null;
    return { mode: 'anchor', section: anchor };
  }
  const [pathPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  // `/school/<slug>/about` → `about`; `/school/<slug>` → home.
  const last = segments.length ? segments[segments.length - 1] : '';
  const looksLikeSlug = segments.length <= 2;
  const section = last && !looksLikeSlug ? last : '';
  return { mode: 'route', section };
}

/** A menu row is editable only when it points inside this site. */
function internalLink(to) {
  const raw = String(to || '').trim();
  if (!raw) return false;
  if (/^(https?:|mailto:|tel:|javascript:)/i.test(raw)) return false;
  return raw.startsWith('/') || raw.startsWith('#');
}

/**
 * Editor pages for one website.
 *
 * @returns {Array<{id,label,kind,mode,section,to,hidden}>} in navbar order.
 *   `mode: 'route'` pages are real URLs; `mode: 'anchor'` pages are sections of
 *   the single-page AI layout and are reached by scrolling.
 */
export function editorPages({ navLinks = [], controls = null } = {}) {
  const rows = [];
  const seen = new Set();

  const push = (row) => {
    if (!row || !row.id) return;
    const key = String(row.id).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(row);
  };

  (Array.isArray(navLinks) ? navLinks : []).forEach((link, index) => {
    if (!internalLink(link?.to)) return;
    const target = splitLink(link.to);
    if (!target) return;
    const id = String(link.id || (target.section || HOME_PAGE)).toLowerCase();
    const isHome = target.mode === 'route' && !target.section;
    push({
      id: isHome ? HOME_PAGE : id,
      label: String(link.label || id).trim() || id,
      kind: link.page ? 'custom' : 'builtin',
      mode: target.mode,
      section: isHome ? '' : target.section,
      to: link.to,
      hidden: false,
      order: index,
    });
  });

  // A custom page hidden from the menu still needs an editor entry, otherwise a
  // client cannot fix it without re-publishing the link. Its URL is rebuilt from
  // the site's own root + the live query string (`?edit=1&preview_token=…`), so
  // opening it keeps the visual editor alive instead of dropping into read-only.
  const routeRow = rows.find((r) => r.mode === 'route' && r.to);
  let pageRoot = '';
  let pageQuery = '';
  if (routeRow) {
    const [pathPart, query = ''] = String(routeRow.to).split('?');
    pageRoot = pathPart.split('#')[0].replace(/\/+$/, '');
    pageQuery = query ? `?${query}` : '';
  }
  getSitePages(controls).forEach((page, index) => {
    if (seen.has(String(page.id).toLowerCase())) return;
    if (rows.some((r) => r.section === page.slug)) return;
    push({
      id: String(page.id).toLowerCase(),
      label: page.label || page.slug,
      kind: 'custom',
      mode: 'route',
      section: page.slug,
      to: pageRoot ? `${pageRoot}/${page.slug}${pageQuery}` : '',
      hidden: !page.visible,
      order: 1000 + index,
    });
  });

  if (!rows.some((r) => r.id === HOME_PAGE)) {
    rows.unshift({ id: HOME_PAGE, label: 'Home', kind: 'builtin', mode: 'route', section: '', to: '', hidden: false, order: -1 });
  }
  return rows;
}
