// The pages editor must mirror what the selected theme actually renders.
// Tabs come from the theme layout + the client's own navbar, never a fixed
// school list, so every current and future business category works.
import { programmeCategories, themeNavTargets } from './siteNav';
import { siteCopy } from './siteCategoryCopy';
import { getSitePages } from './sitePages';

const FAMILY = {
  courses: 'programmes',
  specialities: 'programmes',
  results: 'programmes',
  offers: 'programmes',
};

const SCHOOL_LAYOUT = ['hero', 'about', 'programmes', 'admissions', 'gallery', 'faq', 'testimonials', 'contact'];
const BUSINESS_LAYOUT = ['hero', 'programmes', 'about', 'gallery', 'testimonials', 'faq', 'contact'];

export function editorSections(website) {
  const design = website?.theme_design || {};
  const declared = Array.isArray(design.sections) ? design.sections.filter(Boolean) : [];
  if (declared.length) return declared.map((s) => FAMILY[s] || s);
  return siteCopy(website?.category || website?.business_category).edu ? SCHOOL_LAYOUT : BUSINESS_LAYOUT;
}

function navPlan(website) {
  const plan = themeNavTargets(website?.theme_content || {}, website?.programs || []);
  // Without an AI theme navbar (classic school layouts) fall back to the layout.
  if (plan.length) return plan;
  const sections = editorSections(website);
  return sections
    .filter((s) => s !== 'hero' && s !== 'testimonials')
    .map((s) => ({ id: s, label: '' }));
}

const TAB = {
  home: (label) => ({ id: 'home', label: label || 'Home', icon: 'home', section: '' }),
  about: (label, c) => ({ id: 'about', label: label || c.aboutLabel, icon: 'about', section: 'about' }),
  programmes: (label, c) => ({ id: 'academics', label: label || c.services, icon: 'services', section: 'academics' }),
  admissions: (label, c) => ({ id: 'admissions', label: label || c.admissions, icon: 'admissions', section: 'admissions' }),
  gallery: (label, c) => ({ id: 'gallery', label: label || c.gallery, icon: 'gallery', section: 'gallery' }),
  faq: (label, c) => ({ id: 'faq', label: label || c.faqs, icon: 'faq', section: 'faq' }),
};

export function editorTabs({ website, copy } = {}) {
  const c = copy || siteCopy(website?.category || website?.business_category);
  const sections = editorSections(website);
  const has = (id) => sections.includes(id);
  const categories = programmeCategories(website?.programs);
  const tabs = [];
  const push = (tab) => {
    if (tab && !tabs.some((t) => t.id === tab.id)) tabs.push(tab);
  };

  push({ id: 'inline', label: 'Visual Editor', icon: 'sparkles' });
  push(TAB.home('Home'));
  navPlan(website).forEach((row) => {
    const { id, label } = row;
    if (id === 'home') return;
    if (id.startsWith('cat-')) {
      const name = label;
      if (name) push({ id: `cat:${name}`, label: name, icon: 'services', category: name });
      return;
    }
    if (TAB[id]) push(TAB[id](label, c));
  });

  // Sections the navbar hides still need an editor.
  if (has('about')) push(TAB.about('', c));
  if (has('programmes')) push(TAB.programmes('', c));
  categories.forEach((name) => push({ id: `cat:${name}`, label: name, icon: 'services', category: name }));
  if (has('admissions') || !c.edu) push(TAB.admissions('', c));
  if (has('gallery')) push(TAB.gallery('', c));
  if (has('faq')) push(TAB.faq('', c));

  push({ id: 'images', label: c.edu ? 'Theme Images' : 'Images & Banners', icon: 'images' });
  push({ id: 'contact', label: c.contactTitle, icon: 'contact', section: 'contact' });
  // Notices have their own page on school sites and must be editable there too.
  if (c.edu || (Array.isArray(website?.notices) && website.notices.length)) {
    push({ id: 'notices', label: 'Notices', icon: 'notices', section: 'notices' });
  }
  // One tab per client-added page, so a custom page is not editor-blind.
  getSitePages(website?.theme_controls).forEach((page) => {
    push({
      id: `page:${page.id}`,
      label: page.label || page.slug,
      icon: 'page',
      section: page.slug,
    });
  });
  push({ id: 'nav', label: 'Navbar & Texts', icon: 'nav' });
  return tabs;
}

/** Category a tab edits (own tab, or the whole services tab). */
export function tabCategory(tab) {
  return tab?.category || '';
}

/** Services tab id used for every category - one editing surface per tab. */
export const SERVICES_TAB = 'academics';

export { programmeCategories };
