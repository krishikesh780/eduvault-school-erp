// Canonical public school website navigation — identical on EVERY theme.
// Exactly six pages: Home · About · Academics · Gallery · Admissions · Contact.
// Layouts may differ per theme, the links must not.

export const SITE_PAGES = [
  { id: 'home', label: 'HOME', path: '' },
  { id: 'about', label: 'ABOUT', path: '/about' },
  { id: 'academics', label: 'ACADEMICS', path: '/academics' },
  { id: 'gallery', label: 'GALLERY', path: '/gallery' },
  { id: 'admissions', label: 'ADMISSIONS', path: '/admissions' },
  { id: 'contact', label: 'CONTACT', path: '/contact' },
];

/** Absolute route for one page of a school site (keeps preview query string). */
export function sitePageHref(slug, path, qs = '') {
  return `/school/${slug}${path}${qs}`;
}

/**
 * Nav rows for multi-page themes (1, 2, 3, fallback).
 * Locked set: the same six links on every theme — no per-school label drift.
 */
export function siteNav(_controls, slug, qs = '') {
  return SITE_PAGES.map((p) => ({ ...p, to: sitePageHref(slug, p.path, qs) }));
}

/**
 * Nav rows for single-page themes (the AI / generic layout renders every section
 * on the home page), so each link scrolls to its section instead of 404ing.
 */
export function siteAnchorNav(slug, qs = '') {
  const anchors = {
    home: '',
    about: '#about',
    academics: '#programmes',
    gallery: '#gallery',
    admissions: '#admissions',
    contact: '#contact',
  };
  return SITE_PAGES.map((p) => ({
    ...p,
    to: p.id === 'home' ? sitePageHref(slug, '', qs) : `${sitePageHref(slug, '', qs)}${anchors[p.id]}`,
  }));
}
