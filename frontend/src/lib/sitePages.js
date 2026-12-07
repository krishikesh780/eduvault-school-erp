// Client-added website pages (WordPress-style). Id-addressed: `id` never
// changes, `slug` is the URL. Stored in `theme_controls.pages` (school sites)
// or at the theme content root as `pages` (theme templates).

export const CUSTOM_PAGE_PREFIX = 'page_';

export function cleanSlug(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Normalise whatever the server sent into [{id, slug, label, title, body, image, visible, order}]. */
export function getSitePages(controls) {
  const rows = Array.isArray(controls?.pages) ? controls.pages : [];
  const used = new Set();
  const pages = [];
  rows.forEach((row, index) => {
    if (!row || typeof row !== 'object') return;
    const slug = cleanSlug(row.slug || '');
    if (!slug || used.has(slug)) return;
    used.add(slug);
    const id = /^page_[a-z0-9_-]+$/.test(String(row.id || '')) ? String(row.id) : `${CUSTOM_PAGE_PREFIX}${slug}`;
    pages.push({
      id,
      slug,
      index,
      label: String(row.label || slug.replace(/-/g, ' ')).trim() || slug,
      title: String(row.title || '').trim(),
      body: String(row.body || ''),
      items: (Array.isArray(row.items) ? row.items : []).map((v) => String(v)).filter(Boolean),
      blocks: Array.isArray(row.blocks) ? row.blocks : [],
      image: String(row.image || ''),
      visible: row.visible !== false,
      order: Number.isFinite(Number(row.order)) ? Number(row.order) : index,
    });
  });
  return pages.sort((a, b) => a.order - b.order);
}

/** Visible pages only — what the navbar and the router honour. */
export function visiblePages(controls) {
  return getSitePages(controls).filter((p) => p.visible);
}

/** One page by URL segment (slug) or by its stable id. */
export function findPage(controls, segment) {
  const raw = String(segment || '').toLowerCase().trim();
  if (!raw) return null;
  return getSitePages(controls).find((p) => p.visible && (p.slug === raw || p.id === raw)) || null;
}

/** Real URL for a page (`/school/{slug}` + `/{page-slug}`). */
export function pageHref(base, page) {
  const root = String(base || '').replace(/\/+$/, '');
  return `${root}/${page.slug}`;
}

/** What the inline editor writes to add / remove / rename a page. */
export function makePage(label, slug, index = 0) {
  const s = cleanSlug(slug) || cleanSlug(label) || `page-${Date.now().toString(36)}`;
  return {
    id: `${CUSTOM_PAGE_PREFIX}${s}`,
    slug: s,
    label: String(label || s).trim(),
    title: '',
    body: '',
    items: [],
    blocks: [],
    image: '',
    visible: true,
    order: index,
  };
}
