import { setPath } from './inlineEditor';

// One translation table between the inline editor's keys and a theme template's
// own `content` JSON. Used by the admin console AND the standalone theme viewer,
// so an edit made in either place writes the exact same shape.

export const THEME_LIST_KEYS = {
  programs: 'programmes',
  courses: 'programmes',
  specialities: 'programmes',
  faqs: 'faqs',
  stats: 'stats',
  highlights: 'highlights',
  reviews: 'reviews',
};

export function patchThemeContent(content, key, value) {
  const base = content && typeof content === 'object' ? JSON.parse(JSON.stringify(content)) : {};
  const raw = String(key || '');
  if (!raw) return base;
  if (raw.startsWith('theme_controls.texts.')) return setPath(base, `texts.${raw.slice(21)}`, value);
  if (raw.startsWith('theme_controls.labels.')) return setPath(base, `labels.${raw.slice(22)}`, value);
  // Repeatable lists, custom menu links and client-added sections live at the
  // theme content root (the preview maps them back into `theme_controls`).
  if (raw.startsWith('theme_controls.lists.')) return setPath(base, raw.slice(14), value);
  // Repeatable groups (cards, FAQs, stats, highlights, reviews) — the collections
  // engine writes a whole array, so it must land on the theme's own content key
  // rather than inside `texts`.
  if (raw === 'theme_controls.collections' || raw.startsWith('theme_controls.collections.')) {
    return setPath(base, raw.slice(14), value);
  }
  if (/^(programmes|faqs|stats|highlights|reviews|features|team)$/.test(raw)) {
    return setPath(base, raw, value);
  }
  // Chosen icons per row (`programme_0`: "megaphone") — names, not uploads.
  if (raw === 'theme_controls.icons') return setPath(base, 'icons', value);
  if (raw.startsWith('theme_controls.icons.')) return setPath(base, `icons.${raw.slice(21)}`, value);
  if (raw === 'theme_controls.blocks' || raw.startsWith('theme_controls.blocks.')) {
    return setPath(base, raw.slice(14), value);
  }
  if (raw === 'theme_controls.nav' || raw.startsWith('theme_controls.nav.')) {
    // Custom menu links live beside the theme's own label list (content.nav),
    // never inside it — that list is a plain array of section labels.
    return setPath(base, raw.replace('theme_controls.nav', 'custom_nav'), value);
  }
  if (raw === 'theme_controls.pages' || raw.startsWith('theme_controls.pages.')) {
    return setPath(base, raw.slice(14), value);
  }
  // Site-wide typography + brand colour (never inside `texts`).
  if (raw === 'theme_controls.font') return setPath(base, 'font', value);
  if (raw === 'theme_controls.section_style' || raw.startsWith('theme_controls.section_style.')) {
    return setPath(base, raw.slice(14), value);
  }
  // Section visibility toggles (announcement bar, hero, footer…) live at the
  // content root on a theme template, exactly like on a live site.
  if (raw === 'theme_controls.sections' || raw.startsWith('theme_controls.sections.')) {
    return setPath(base, raw.slice(14), value);
  }
  if (raw === 'theme_controls.brand_color') return setPath(base, 'brand_color', value);
  if (raw === 'theme_controls.field_styles' || raw.startsWith('theme_controls.field_styles.')) {
    return setPath(base, raw.slice(14), value);
  }
  if (raw.startsWith('theme_images.')) return setPath(base, `images.${raw.slice(13)}`, value);
  // Photo / video gallery rows (WordPress-style add + delete) live at the root.
  if (raw === 'photos' || raw === 'videos') return setPath(base, raw, value);
  // Gallery tiles the client deleted (by index) — theme grid, stock photos included.
  if (raw === 'theme_controls.hidden_tiles') return setPath(base, 'hidden_tiles', value);
  if (raw === 'theme_controls.hidden_gallery') return setPath(base, 'hidden_gallery', value);
  // Elements / whole rows the client hid. Kept at the content root, the same
  // shape a live site stores on its `theme_controls`.
  if (raw === 'theme_controls.hidden_items') return setPath(base, 'hidden_items', value);
  if (raw.startsWith('theme_content.')) return setPath(base, raw.slice(14), value);
  if (raw.startsWith('theme_design.')) return base;
  const m = raw.match(/^(programs|courses|specialities|faqs|stats|highlights|reviews)\.(\d+)(?:\.([A-Za-z0-9_]+))?$/);
  if (m) {
    const group = THEME_LIST_KEYS[m[1]];
    return m[3] ? setPath(base, `${group}.${m[2]}.${m[3]}`, value) : setPath(base, `${group}.${m[2]}`, value);
  }
  // Real contact data (not display copy) stays at the theme content root.
  if (/^(phone|email|address|city|school_hours|google_maps_url)$/.test(raw)) return setPath(base, raw, value);
  // Anything else is a free-form label/text captured by the inline editor.
  return setPath(base, `texts.${raw}`, value);
}

/** Empty string = "un-save / reset" → drop the key so the theme default returns. */
export function pruneThemeContent(content) {
  const out = content && typeof content === 'object' ? content : {};
  ['texts', 'labels', 'images'].forEach((group) => {
    const map = out[group];
    if (!map || typeof map !== 'object') return;
    Object.keys(map).forEach((k) => {
      if (map[k] === '' || map[k] == null) delete map[k];
    });
    if (!Object.keys(map).length) delete out[group];
  });
  // NOTE: `collections` (live-site repeatable groups) is deliberately absent —
  // an empty array is meaningful there ("the client removed every card"), so it
  // must survive pruning instead of falling back to the theme defaults.
  ['lists', 'nav', 'custom_nav', 'pages', 'blocks', 'icons', 'section_style', 'field_styles', 'photos', 'videos', 'hidden_tiles', 'hidden_gallery', 'hidden_items', 'sections'].forEach((group) => {
    const rows = out[group];
    if (rows == null) return;
    if (Array.isArray(rows) && !rows.length) delete out[group];
    if (!Array.isArray(rows) && typeof rows === 'object' && !Object.keys(rows).length) delete out[group];
  });
  // `font` / `brand_color`: drop them when reset so the theme default returns.
  if (out.font && typeof out.font === 'object') {
    if (!out.font.family || out.font.family === 'default') delete out.font;
  } else if (out.font != null && !out.font) {
    delete out.font;
  }
  if (out.brand_color === '' || out.brand_color == null) delete out.brand_color;
  return out;
}

/** Theme content JSON → the `theme_controls` shape every theme renderer reads. */
export function themeControlsFromContent(content) {
  const c = content && typeof content === 'object' ? content : {};
  const pick = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const contactRoot = {};
  ['phone', 'email', 'address', 'city', 'school_hours', 'google_maps_url'].forEach((k) => {
    if (typeof c[k] === 'string' && c[k].trim()) contactRoot[k] = c[k];
  });
  return {
    contactRoot,
    controls: {
      texts: pick(c.texts),
      labels: pick(c.labels),
      lists: pick(c.lists),
      icons: pick(c.icons),
      section_style: pick(c.section_style),
      field_styles: pick(c.field_styles),
      blocks: Array.isArray(c.blocks) ? c.blocks : [],
      pages: Array.isArray(c.pages) ? c.pages : [],
      // Repeatable groups a live site owns outside the tenant columns (stats,
      // highlights, reviews). Empty array = the client removed every row.
      collections: pick(c.collections),
      hidden_tiles: Array.isArray(c.hidden_tiles) ? c.hidden_tiles : [],
      hidden_gallery: Array.isArray(c.hidden_gallery) ? c.hidden_gallery : [],
      // Whole-row / whole-element hidden paths (index based, see siteCollections).
      hidden_items: Array.isArray(c.hidden_items) ? c.hidden_items.map(String) : [],
      // Section show/hide toggles — the announcement bar lives here.
      sections: pick(c.sections),
      nav: Array.isArray(c.nav) ? c.nav : [],
      font: c.font && typeof c.font === 'object' ? c.font : { family: '', scope: 'all', weight: 'regular' },
      brand_color: typeof c.brand_color === 'string' ? c.brand_color : '',
    },
  };
}
