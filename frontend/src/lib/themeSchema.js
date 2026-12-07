// Theme visual-schema coverage checker.
//
// In edit mode the theme page renders every editable piece of copy inside a
// `[data-edit-key]` wrapper (see useSiteInlineEdit). This module walks the real
// DOM, counts visible text leaves + images, and verifies each is wrapped, so a
// theme can only be published when 100% of its rendered copy is editable —
// WordPress-style section-by-section control, enforced at runtime.

export const SECTION_SCHEMA = {
  hero: { label: 'Hero', textKeys: ['tagline', 'hero_title', 'hero_subtitle', 'hero_cta_primary', 'hero_cta_secondary'], imageKeys: ['hero_campus', 'classroom', 'admissions', 'campus_life'] },
  stats: { label: 'Stats', textKeys: [], imageKeys: [] },
  'trust-stats': { label: 'Stats', textKeys: [], imageKeys: [] },
  about: { label: 'About & Leadership', textKeys: ['about_title', 'about_description', 'leader_name', 'leader_designation', 'leader_experience', 'leader_message', 'leader_quote'], imageKeys: ['leader_photo', 'campus_life'] },
  programmes: { label: 'Programmes', textKeys: ['programmes_title'], imageKeys: [] },
  courses: { label: 'Programmes', textKeys: ['programmes_title'], imageKeys: [] },
  specialities: { label: 'Programmes', textKeys: ['programmes_title'], imageKeys: [] },
  results: { label: 'Results', textKeys: ['programmes_title'], imageKeys: [] },
  gallery: { label: 'Gallery', textKeys: ['gallery_sub', 'site_gallery_title'], imageKeys: [] },
  testimonials: { label: 'Reviews', textKeys: ['reviews_title', 'reviews_sub', 'reviews_avg', 'reviews_count'], imageKeys: [] },
  reviews: { label: 'Reviews', textKeys: [], imageKeys: [] },
  faq: { label: 'FAQs', textKeys: ['faq_title'], imageKeys: [] },
  admissions: { label: 'Admissions', textKeys: ['admissions_title', 'adm_intro'], imageKeys: [] },
  contact: { label: 'Contact', textKeys: ['contact_title', 'contact_subtitle'], imageKeys: [] },
};

export const KNOWN_SECTION_IDS = Object.keys(SECTION_SCHEMA);

// Duplicate-capable ids collapse into one family so a theme that renders
// "programmes" vs "courses" vs "specialities" still scores against one row.
const FAMILY = {
  programmes: 'programmes', courses: 'programmes', specialities: 'programmes', offers: 'programmes', results: 'programmes',
  testimonials: 'testimonials', reviews: 'testimonials',
  'trust-stats': 'stats', stats: 'stats',
};

export const familyOf = (id) => FAMILY[String(id || '').toLowerCase()] || String(id || '').toLowerCase();

export function isKnownSection(id) {
  return Object.prototype.hasOwnProperty.call(SECTION_SCHEMA, id);
}

export function sectionLabel(id) {
  const key = familyOf(id);
  return (SECTION_SCHEMA[key] && SECTION_SCHEMA[key].label) || key || 'Site';
}

// Editor chrome (toolbars, panels, insert rails, add/remove buttons) is not
// theme copy and must never count toward coverage.
const CHROME = '[data-edit-panel], [data-edit-ui], [data-insert-slot], [data-schema-skip], script, style, noscript, svg, [aria-hidden="true"]';
// Interactive form controls are editor affordances, not authored copy.
const CONTROLS = 'button, input, textarea, select, option, label, [contenteditable]';

const SYMBOL_ONLY = (s) => !/\p{L}|\p{N}/u.test(s);

const isHidden = (el, view) => {
  if (!el || el.nodeType !== 1) return true;
  const style = (view || window).getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return true;
  return false;
};

const inChrome = (el, root) => {
  let n = el;
  while (n && n !== root && n !== document.body) {
    if (n.nodeType === 1 && n.matches && n.matches(CHROME)) return true;
    n = n.parentElement;
  }
  return false;
};

const inControl = (el, root) => {
  let n = el;
  while (n && n !== root && n !== document.body) {
    if (n.nodeType === 1 && n.matches && n.matches(CONTROLS)) return true;
    n = n.parentElement;
  }
  return false;
};

const hasEditKey = (el, root) => {
  let n = el;
  while (n && n !== root && n !== document.body) {
    if (n.nodeType === 1 && n.hasAttribute && n.hasAttribute('data-edit-key')) return true;
    n = n.parentElement;
  }
  return false;
};

const hasImageEdit = (el, root) => {
  let n = el;
  while (n && n !== root && n !== document.body) {
    if (n.nodeType === 1 && n.hasAttribute) {
      if (n.hasAttribute('data-edit-key')) return true;
      if (n.hasAttribute('data-edit-photos') || n.hasAttribute('data-edit-tiles') || n.hasAttribute('data-edit-list')) return true;
    }
    n = n.parentElement;
  }
  return false;
};

const sectionOf = (el, root) => {
  let n = el;
  while (n && n !== root && n !== document.body) {
    if (n.nodeType === 1) {
      const id = n.getAttribute && n.getAttribute('id');
      if (id && isKnownSection(id)) return id;
      const skin = n.getAttribute && n.getAttribute('data-skin');
      if (skin && isKnownSection(skin)) return skin;
      const sec = n.getAttribute && n.getAttribute('data-edit-section');
      if (sec && isKnownSection(sec)) return sec;
    }
    n = n.parentElement;
  }
  return null;
};

const blank = (report, id) => {
  const key = id ? familyOf(id) : '__site';
  if (!report.sections[key]) {
    report.sections[key] = { id: key, rendered: true, editable: 0, total: 0 };
  }
  return report.sections[key];
};

/**
 * Walk `root` and compute editable coverage.
 * Returns { textTotal, textEditable, imgTotal, imgEditable, sections, nonEditable, declaredSections }.
 */
export function scanCoverage(root, design, win) {
  const view = win || (typeof window !== 'undefined' ? window : null);
  const rootEl = root && root.nodeType === 1 ? root : document.body;
  const report = {
    textTotal: 0,
    textEditable: 0,
    imgTotal: 0,
    imgEditable: 0,
    sections: {},
    nonEditable: [],
    declaredSections: (Array.isArray(design && design.sections) ? design.sections : []).map(familyOf),
  };

  const walk = (node) => {
    if (!node) return;
    if (node.nodeType === 3) {
      const text = node.nodeValue || '';
      if (!text.trim()) return;
      if (SYMBOL_ONLY(text)) return;
      const parent = node.parentElement;
      if (!parent || inChrome(parent, rootEl)) return;
      const editable = hasEditKey(parent, rootEl);
      if (editable) {
        report.textTotal += 1;
        report.textEditable += 1;
        blank(report, sectionOf(parent, rootEl)).editable += 1;
        blank(report, sectionOf(parent, rootEl)).total += 1;
      } else if (inControl(parent, rootEl)) {
        // Add/remove buttons, inputs, labels — editor chrome, not copy.
        return;
      } else if (text.trim().length <= 1) {
        // Decorative single glyphs/initials (avatar letters, counts) derived
        // from already-editable fields are not authored copy.
        return;
      } else {
        report.textTotal += 1;
        const sec = sectionOf(parent, rootEl) || '__site';
        blank(report, sec).total += 1;
        report.nonEditable.push({
          section: sec,
          label: text.trim().replace(/\s+/g, ' ').slice(0, 80),
          el: parent,
        });
      }
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.matches && node.matches(CHROME)) return;
    if (isHidden(node, view)) return;

    if (node.tagName === 'IMG') {
      const src = node.getAttribute('src') || '';
      if (!src || src.startsWith('data:')) return;
      if (inChrome(node, rootEl) || inControl(node, rootEl)) return;
      report.imgTotal += 1;
      const editable = hasImageEdit(node, rootEl);
      if (editable) {
        report.imgEditable += 1;
        blank(report, sectionOf(node, rootEl)).editable += 1;
        blank(report, sectionOf(node, rootEl)).total += 1;
      } else {
        const sec = sectionOf(node, rootEl) || '__site';
        blank(report, sec).total += 1;
        report.nonEditable.push({ section: sec, label: 'Image', el: node });
      }
      return;
    }

    // Recurse (avoid descending into textarea/select values which are editor chrome).
    if (node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.tagName === 'INPUT') return;
    for (let i = 0; i < node.childNodes.length; i += 1) {
      walk(node.childNodes[i]);
    }
  };

  walk(rootEl);
  return report;
}

/** score + complete flag from a scanCoverage report. */
export function computeScore(report) {
  const total = (report.textTotal || 0) + (report.imgTotal || 0);
  const editable = (report.textEditable || 0) + (report.imgEditable || 0);
  if (!total) return { score: 0, editable: 0, total: 0, complete: false };
  const score = Math.round((editable / total) * 100);
  return { score, editable, total, complete: editable === total };
}

export function highlightNonEditable(report) {
  clearHighlight();
  (report.nonEditable || []).forEach((m) => {
    const el = m && m.el;
    if (el && el.classList) el.classList.add('schema-miss');
  });
}

export function clearHighlight() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('.schema-miss').forEach((el) => el.classList.remove('schema-miss'));
}

/**
 * Contract every theme must satisfy (system, AI-generated or client custom):
 * the sections a theme declares must all be ids the visual editor knows, and
 * every rendered text/image must be wrapped by `ed`/`edImg` (checked at runtime
 * by `scanCoverage`). Used by the Themes console as a save-time guard so a new
 * theme can never ship with an off-schema section list.
 */
export function validateThemeSections(design) {
  const declared = Array.isArray(design && design.sections) ? design.sections.map((s) => String(s)) : [];
  const unknown = declared.filter((id) => !isKnownSection(familyOf(id)));
  return { declared, unknown, ok: unknown.length === 0 };
}
