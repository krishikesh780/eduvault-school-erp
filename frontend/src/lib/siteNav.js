// Canonical public school website navigation — identical on EVERY theme.
// Home · About · Academics · Gallery · Notices · Admissions · Contact
// Layouts may differ per theme, the links must not.

import { visiblePages } from './sitePages';
import { siteCopy } from './siteCategoryCopy';
import { CATEGORY_PREFIXES } from './siteRoutes';

/** URL prefix (`gym`, `digital-marketing`) back to the category key. */
function categoryFromPrefix(prefix) {
  const raw = String(prefix || 'school').trim().toLowerCase();
  const hit = Object.entries(CATEGORY_PREFIXES).find(([, value]) => value === raw);
  return hit ? hit[0] : raw.replace(/-/g, '_');
}

/** Default navbar wording for this industry. Saved Edit Theme labels still win. */
function industryNavLabel(id, fallback, prefix) {
  const copy = siteCopy(categoryFromPrefix(prefix));
  if (copy.edu) return fallback;
  if (id === 'academics') return String(copy.servicesPlural || copy.services || fallback).toUpperCase();
  if (id === 'admissions') return String(copy.admissions || fallback).toUpperCase();
  if (id === 'gallery') return String(copy.gallery || fallback).toUpperCase();
  return fallback;
}

export const SITE_PAGES = [
  { id: 'home', label: 'HOME', path: '' },
  { id: 'about', label: 'ABOUT', path: '/about' },
  { id: 'academics', label: 'ACADEMICS', path: '/academics' },
  { id: 'gallery', label: 'GALLERY', path: '/gallery' },
  { id: 'admissions', label: 'ADMISSIONS', path: '/admissions' },
  { id: 'contact', label: 'CONTACT', path: '/contact' },
  { id: 'notices', label: 'NOTICES', path: '/notices' },
];

// Notices always sits last in the navbar and is painted as a highlighted pill
// on every theme so parents actually notice exam/result updates.
export const HIGHLIGHTED_NAV_ID = 'notices';

/** Absolute route for one page of a site (keeps preview query string). */
export function sitePageHref(slug, path, qs = '', prefix = 'school') {
  const base = `/${String(prefix || 'school').toLowerCase()}/${slug}`;
  return `${base}${path}${qs}`;
}

/** Saved navbar label from Edit Theme → Visual Editor (theme_controls.texts). */
export function navLabel(controls, id, fallback) {
  const key = `nav_${String(id || '').replace(/[^a-z0-9]/gi, '_').toLowerCase()}`;
  const saved = controls?.texts?.[key];
  return saved && String(saved).trim() ? saved : fallback;
}

/**
 * Nav rows for multi-page themes (1, 2, 3, fallback).
 * Locked set: the same links on every theme — no per-school label drift.
 */
export function siteNav(controls, slug, qs = '', prefix = 'school', base = '') {
  const root = String(base || sitePageHref(slug, '', '', prefix)).replace(/\/+$/, '');
  const rows = SITE_PAGES.map((p) => ({
    ...p,
    label: navLabel(controls, p.id, industryNavLabel(p.id, p.label, prefix)),
    to: `${root}${p.path || ''}${qs}`,
  }));
  return withCustomLinks(rows, controls, root, qs);
}

/** Super Admin turned the notice section off for this site. */
export function noticesHidden(controls) {
  return Boolean(controls && controls.sections && controls.sections.notices === false);
}

/**
 * Client-added menu links (Edit Theme → Add → Menu link) sit after the pages.
 * `qs` (e.g. `?edit=1&preview_token=…`) is carried onto every internal link so a
 * client page opened from the navbar keeps the visual editor alive.
 */
export function withCustomLinks(rows, controls, base = '', qs = '') {
  const saved = Array.isArray(controls?.nav) ? controls.nav : [];
  // `base` may already carry a query string (themeNavItems builds it with `qs`);
  // strip it here so appending `qs` to a page URL never duplicates the query.
  const root = String(base || deriveBase(rows))
    .split('#')[0]
    .split('?')[0]
    .replace(/\/+$/, '');
  // The notice section is off → its link leaves the bar too (no dead page).
  const liveRows = (Array.isArray(rows) ? rows : []).filter(
    (row) => !(row && row.id === 'notices' && noticesHidden(controls)),
  );
  const custom = saved
    .filter(
      (row) =>
        row &&
        row.custom &&
        row.visible !== false &&
        !String(row.id || '').startsWith('page_') &&
        String(row.label || '').trim()
    )
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
    .map((row, i) => ({
      id: row.id || `nav_custom_${i + 1}`,
      label: navLabel(controls, row.id, row.label),
      to: row.href || '#contact',
      custom: true,
    }));
  // A page the client hid from the menu keeps its own URL, it just leaves the bar.
  const hidden = new Set(saved.filter((r) => r && r.visible === false).map((r) => r.id));
  const pages = visiblePages(controls)
    .filter((page) => !hidden.has(page.id))
    .map((page) => ({
      id: page.id,
      label: navLabel(controls, page.id, page.label),
      to: `${root}/${page.slug}${qs}`,
      page: true,
      custom: true,
    }));
  return applyNavOrder([...liveRows, ...pages, ...custom], controls);
}

/**
 * The saved Navbar menu (order · visibility · labels) is the single source of
 * truth for the whole bar — built-in links, custom pages and custom links
 * alike. Anything it does not mention keeps its natural position.
 */
export function applyNavOrder(rows, controls) {
  const saved = Array.isArray(controls?.nav) ? controls.nav : [];
  const list = Array.isArray(rows) ? rows : [];
  if (!saved.length) return list;
  const byId = new Map(list.map((r) => [r.id, r]));
  const out = [];
  saved.forEach((row) => {
    if (!row || !row.id) return;
    const alias = CONTROL_TO_TARGET[row.id] || row.id;
    const base = byId.get(row.id) || byId.get(alias);
    if (row.visible === false) {
      if (base) byId.delete(base.id);
      return;
    }
    if (!base) return;
    byId.delete(base.id);
    out.push(
      String(row.label || '').trim()
        ? { ...base, label: navLabel(controls, base.id, row.label) }
        : base
    );
  });
  byId.forEach((r) => out.push(r));
  return out;
}

/** Base site URL from the rows already built (`/school/{slug}` etc.). */
function deriveBase(rows) {
  const first = (rows || []).find((r) => typeof r.to === 'string' && r.to);
  if (!first) return '';
  const to = first.to.split('#')[0].split('?')[0];
  return to.replace(/\/[a-z0-9-]+$/i, '') || '';
}

/**
 * Client-added pages become real navbar entries right after the built-in ones,
 * addressed by id so a rename (label/title) never breaks the URL.
 */
export function appendCustomPages(rows, controls, base, qs = '') {
  const pages = visiblePages(controls);
  if (!pages.length) return rows;
  const root = String(base || '').replace(/\/+$/, '');
  return [
    ...rows,
    ...pages.map((page) => ({
      id: page.id,
      label: navLabel(controls, page.id, page.label),
      to: `${root}/${page.slug}${qs}`,
      page: true,
      custom: true,
    })),
  ];
}

/**
 * Nav rows for a themed client site: labels come from the theme's own
 * `theme_content.nav` and are mapped onto the section ids the renderer emits,
 * so a tax site never shows a school navbar. Links are de-duplicated (three
 * labels can point at one rendered section) and any link whose section is not
 * rendered in this theme's layout is dropped — every nav item must work.
 */
/** Stable anchor id for a service / programme category ("Individuals" → "individuals"). */
export function anchorSlug(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Distinct category names used by a site's programmes (services, courses…). */
export function programmeCategories(programs) {
  const out = [];
  (Array.isArray(programs) ? programs : []).forEach((p) => {
    const name = String(p?.category || '').trim();
    if (name && !out.some((n) => n.toLowerCase() === name.toLowerCase())) out.push(name);
  });
  return out;
}

export function themeNavTargets(themeContent, programs = []) {
  const labels = Array.isArray(themeContent?.nav)
    ? themeContent.nav.map((l) => String(l || '').trim()).filter(Boolean)
    : [];
  if (!labels.length) return [];

  // A navbar label that names one of the site's own service categories links
  // straight to that group, so "Individuals" / "Business" are real pages.
  const categories = programmeCategories(programs);
  const categoryFor = (label) => {
    const slug = anchorSlug(label);
    if (!slug) return null;
    return categories.find((name) => anchorSlug(name) === slug) || null;
  };

  const targetFor = (label) => {
    const l = label.toLowerCase();
    const cat = categoryFor(label);
    if (cat) return `cat-${anchorSlug(cat)}`;
    if (/home/.test(l)) return 'home';
    if (/about|process|why|story|vision|research/.test(l)) return 'about';
    if (/academic|service|course|program|menu|test|treatment|listing|project|package|product|department|doctor|trainer|faculty|member|medicine|individual|business/.test(l)) return 'programmes';
    if (/result|rank|topper|placement|work|gallery|portfolio|achievement|case|campus/.test(l)) return 'gallery';
    if (/admission|apply|enrol|demo|visit/.test(l)) return 'admissions';
    if (/faq|pricing|question|\bplan\b|report|refill|delivery|insurance|\bemi\b/.test(l)) return 'faq';
    return 'contact';
  };
  // When several labels land on one section, keep the most descriptive label.
  const PREFERRED = {
    programmes: /service|programme|program|course|department|medicine|test|listing|product|package|treatment/i,
    gallery: /gallery|work|portfolio|placement|campus|result/i,
    faq: /faq|question|pricing|plan|insurance|report/i,
    about: /about|process|why|story|vision|research/i,
    admissions: /admission|apply|enrol|demo|visit/i,
    contact: /contact/i,
  };

  const picked = new Map();
  let home = null;
  labels.forEach((label) => {
    const target = targetFor(label);
    if (target === 'home') {
      if (!home) home = label;
      return;
    }
    const current = picked.get(target);
    const preferred = PREFERRED[target];
    if (!current) {
      picked.set(target, label);
    } else if (preferred && preferred.test(label) && !preferred.test(current)) {
      picked.set(target, label);
    }
  });
  const plan = [{ id: 'home', label: home || 'Home' }];
  picked.forEach((label, target) => plan.push({ id: target, label }));
  return plan;
}

// Controls (Theme Content Control panel) still use the legacy school ids.
const CONTROL_TO_TARGET = {
  home: 'home',
  about: 'about',
  academics: 'programmes',
  gallery: 'gallery',
  admissions: 'admissions',
  contact: 'contact',
};

/**
 * Nav rows for a themed client site: labels come from the theme's own
 * `theme_content.nav` and are mapped onto the section ids the renderer emits,
 * so a tax site never shows a school navbar. Links are de-duplicated and any
 * link whose section is not rendered is dropped; the client's Navbar menu
 * control (labels / visibility / order) then wins over the theme defaults.
 */
export function themeNavItems(themeContent, slug, qs = '', design = null, basePath = '', site = null, controls = null, prefix = 'school') {
  const plan = themeNavTargets(themeContent, site?.programs || []);
  if (!plan.length) return null;

  // The renderer always adds about / admissions / contact / testimonials, and
  // folds courses/results/specialities into the single `programmes` section.
  const FAMILY = { courses: 'programmes', specialities: 'programmes', results: 'programmes', offers: 'programmes' };
  const declared = Array.isArray(design?.sections) && design.sections.length ? design.sections : null;
  const available = declared
    ? new Set([
        ...declared.map((s) => FAMILY[s] || s),
        'about',
        'admissions',
        'contact',
        'testimonials',
      ])
    : null;

  const usable = plan.filter((row) => {
    if (row.id === 'home') return true;
    // Category links exist only because that group has items.
    if (row.id.startsWith('cat-')) return true;
    if (available && !available.has(row.id)) return false;
    // Sections that render nothing (no programmes / no FAQs) must not be linked.
    if (site) {
      if (row.id === 'programmes' && !(site.programs || []).length) return false;
      if (row.id === 'faq' && !(site.faqs || []).length) return false;
      if (
        row.id === 'gallery' &&
        !(site.gallery || []).length &&
        !(site.photos || []).length &&
        !(site.videos || []).length
      )
        return false;
    }
    return true;
  });

  // Apply the saved Navbar menu control (labels, visibility, order).
  const saved = Array.isArray(controls?.nav) ? controls.nav : [];
  let rows = usable;
  if (saved.length) {
    const byTarget = new Map(usable.map((r) => [r.id, r]));
    const ordered = [];
    saved.forEach((row) => {
      const target = CONTROL_TO_TARGET[row.id] || row.id;
      if (row.visible === false) {
        byTarget.delete(target);
        return;
      }
      const base = byTarget.get(target);
      if (!base) return;
      byTarget.delete(target);
      ordered.push({ ...base, label: (row.label || '').trim() || base.label });
    });
    byTarget.forEach((row) => ordered.push(row));
    rows = ordered;
  }

  const base = basePath || sitePageHref(slug, '', qs, prefix);
  const mapped = rows.map((row) => ({
    id: row.id === 'home' ? 'home' : row.id,
    label: String(navLabel(controls, row.id, row.label)).toUpperCase(),
    to: `${base}${row.id === 'home' ? '' : `#${row.id}`}`,
  }));
  return withCustomLinks(mapped, controls, base, qs);
}

// Every non-education category ships its own navigation.
export const EDUCATIONAL_CATEGORIES = ['school', 'coaching', 'university'];

/**
 * Nav rows for single-page themes (the AI / generic layout renders sections on
 * the home page), so each link scrolls to its section. Notices is a real page
 * because a notice board needs its own list view.
 */
export function siteAnchorNav(slug, qs = '', prefix = 'school', controls = null, base = '') {
  const anchors = {
    home: '',
    about: '#about',
    academics: '#programmes',
    gallery: '#gallery',
    admissions: '#admissions',
    contact: '#contact',
  };
  const root = String(base || sitePageHref(slug, '', '', prefix)).replace(/\/+$/, '');
  const rows = SITE_PAGES.map((p) => ({
    ...p,
    to: p.id === 'notices' ? `${root}/notices${qs}` : `${root}${qs}${anchors[p.id] || ''}`,
  }));
  // Same saved menu every other theme uses: labels, hiding, drag order, plus
  // client-added pages and custom links (all of it kept in one ordered list).
  return withCustomLinks(
    rows.map((r) => ({ ...r, label: navLabel(controls, r.id, industryNavLabel(r.id, r.label, prefix)) })),
    controls,
    root,
    qs
  );
}
