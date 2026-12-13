// Client-selectable typography for every website theme (all 10 categories).
// Stored on the school website as `theme_controls.font`:
//   { family: 'inter', scope: 'all' | 'heading' | 'body', weight: 'regular' | 'medium' | 'semibold' | 'bold' }
// An empty / "default" family means "use the theme's own font" (reset to default).

import { ensureText } from './colorSafe';

export const FONT_CATALOG = [
  { id: 'default', label: 'Theme default (recommended)', stack: '' },
  { id: 'inter', label: 'Inter — modern UI', stack: "'Inter', system-ui, -apple-system, sans-serif" },
  { id: 'arial', label: 'Arial — safe & universal', stack: 'Arial, Helvetica, sans-serif' },
  { id: 'helvetica', label: 'Helvetica Neue — crisp', stack: "'Helvetica Neue', Helvetica, Arial, sans-serif" },
  { id: 'poppins', label: 'Poppins — geometric', stack: "'Poppins', 'Inter', sans-serif" },
  { id: 'roboto', label: 'Roboto — neutral', stack: "'Roboto', Arial, sans-serif" },
  { id: 'lato', label: 'Lato — friendly', stack: "'Lato', 'Segoe UI', sans-serif" },
  { id: 'montserrat', label: 'Montserrat — bold display', stack: "'Montserrat', 'Inter', sans-serif" },
  { id: 'source-sans', label: 'Source Sans 3 — editorial UI', stack: "'Source Sans 3', 'Segoe UI', sans-serif" },
  { id: 'verdana', label: 'Verdana — high legibility', stack: 'Verdana, Geneva, sans-serif' },
  { id: 'georgia', label: 'Georgia — classic serif', stack: "Georgia, 'Times New Roman', serif" },
  { id: 'playfair', label: 'Playfair Display — editorial serif', stack: "'Playfair Display', Georgia, serif" },
  { id: 'merriweather', label: 'Merriweather — serif text', stack: "'Merriweather', Georgia, serif" },
  { id: 'times', label: 'Times New Roman — traditional', stack: "'Times New Roman', Times, serif" },
  { id: 'courier', label: 'Courier — monospace', stack: "'Courier Prime', 'Courier New', monospace" },
];

export const FONT_SCOPES = [
  { id: 'all', label: 'Apply to all text (headings + body)' },
  { id: 'heading', label: 'Apply to headings only' },
  { id: 'body', label: 'Apply to body text only' },
];

export const FONT_WEIGHTS = [
  { id: 'regular', label: 'Regular (400)', value: '400' },
  { id: 'medium', label: 'Medium (500)', value: '500' },
  { id: 'semibold', label: 'Semi-bold (600)', value: '600' },
  { id: 'bold', label: 'Bold (700)', value: '700' },
];

const SCOPE_IDS = FONT_SCOPES.map((s) => s.id);
const WEIGHT_MAP = Object.fromEntries(FONT_WEIGHTS.map((w) => [w.id, w.value]));

export function fontById(id) {
  const key = String(id || '').trim().toLowerCase();
  return FONT_CATALOG.find((f) => f.id === key) || FONT_CATALOG[0];
}

/** Normalised font choice from a website row or theme_controls object. */
export function resolveFontChoice(source) {
  const raw =
    source && typeof source === 'object'
      ? source.font && typeof source.font === 'object'
        ? source.font
        : source.theme_controls?.font
      : null;
  const family = String(raw?.family || '').trim().toLowerCase();
  const scope = SCOPE_IDS.includes(String(raw?.scope || '').toLowerCase())
    ? String(raw.scope).toLowerCase()
    : 'all';
  const weight = WEIGHT_MAP[String(raw?.weight || '').toLowerCase()] ? String(raw.weight).toLowerCase() : 'regular';
  const chosen = fontById(family);
  return {
    family: family && family !== 'default' ? chosen.id : '',
    label: chosen.label,
    stack: chosen.stack,
    scope,
    weight,
    weightValue: WEIGHT_MAP[weight] || '400',
    isDefault: !family || family === 'default' || !chosen.stack,
  };
}

/** The font the theme would render without any client override. */
export function themeHeadingStack(website) {
  const pair = website?.theme_design?.font_pair;
  const map = {
    modern: "'Inter', system-ui, sans-serif",
    classic: "Georgia, 'Times New Roman', serif",
    editorial: "'Playfair Display', Georgia, serif",
    geometric: "'Poppins', 'Inter', sans-serif",
  };
  return map[pair] || "'Poppins', system-ui, sans-serif";
}

/** Inline style for the site root (only when the client picked a font). */
export function fontRootStyle(choice) {
  if (!choice || choice.isDefault) return undefined;
  const style = {};
  if (choice.scope === 'all' || choice.scope === 'body') style.fontFamily = choice.stack;
  if (choice.weightValue !== '400') style.fontWeight = choice.weightValue;
  return Object.keys(style).length ? style : undefined;
}

/** CSS rule that pins the chosen font onto headings (or restores the theme font). */
export function fontHeadingCss(choice, themeStack) {
  if (!choice || choice.isDefault) return '';
  const headingStack = choice.scope === 'body' ? themeStack : choice.stack;
  if (!headingStack) return '';
  const selector = '.site-font-scope h1, .site-font-scope h2, .site-font-scope h3, .site-font-scope h4, .site-font-scope h5, .site-font-scope h6';
  return `${selector} { font-family: ${headingStack} !important; }`;
}

/** Google Fonts families that are not installed locally (loaded on demand). */
export const GOOGLE_FONT_FAMILIES = [
  'Inter:wght@400;500;600;700;800',
  'Lato:wght@400;700;900',
  'Merriweather:wght@400;700;900',
  'Montserrat:wght@400;500;600;700;800',
  'Playfair+Display:wght@400;500;600;700;800',
  'Roboto:wght@400;500;700;900',
  'Source+Sans+3:wght@400;500;600;700',
];

let fontsRequested = false;
/** Load the optional web fonts once, only when a site actually uses them. */
export function ensureSiteFonts() {
  if (fontsRequested || typeof document === 'undefined') return;
  fontsRequested = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?${GOOGLE_FONT_FAMILIES.map((f) => `family=${f}`).join('&')}&display=swap`;
  document.head.appendChild(link);
}

// ---- Per-section style tokens (Elementor-style, but safe) ----
// A section can only pick a curated token, never a free colour/font, so a
// non-technical client can restyle one block without breaking the theme.
export const SECTION_FONT_TOKENS = [
  { id: 'inherit', label: 'Theme default' },
  { id: 'heading', label: 'Heading font' },
  { id: 'body', label: 'Body font' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Monospace' },
];

export const SECTION_COLOR_TOKENS = [
  { id: 'inherit', label: 'Theme default' },
  { id: 'accent', label: 'Brand accent' },
  { id: 'dark', label: 'Dark text' },
  { id: 'muted', label: 'Muted text' },
  { id: 'light', label: 'Light text' },
];

const SECTION_FONT_STACKS = {
  serif: "Georgia, 'Times New Roman', serif",
  mono: "'Courier Prime', 'Courier New', monospace",
};

/**
 * Inline style for one custom section. `pal` is the theme palette
 * ({ s600, s700, hex }), `headingStack` the theme's own heading font.
 * Returns undefined when the section keeps the theme look.
 */
export function sectionStyle(block, pal = {}, headingStack = '', paper = '#ffffff') {
  const scope = String(block?.font || 'inherit').toLowerCase();
  const token = String(block?.color || 'inherit').toLowerCase();
  const style = {};
  if (scope === 'heading') {
    if (headingStack) style['--sec-font'] = headingStack;
  } else if (SECTION_FONT_STACKS[scope]) {
    style['--sec-font'] = SECTION_FONT_STACKS[scope];
  }
  const hex =
    token === 'accent'
      ? pal.s600 || pal.hex
      : token === 'dark'
        ? '#0f172a'
        : token === 'muted'
          ? '#475569'
          : token === 'light'
            ? '#ffffff'
            : '';
  // A text token must read on the section's own paper: a pale brand used as the
  // accent colour, or "light" text on a white block, would otherwise vanish.
  if (hex) style['--sec-color'] = ensureText(hex, paper, 3.2);
  Object.keys(style).forEach((k) => style[k] === undefined && delete style[k]);
  return Object.keys(style).length ? style : undefined;
}

/** Site-wide brand colour override (validated hex) or '' for the theme default. */
export function brandColorOverride(controls) {
  const raw = String(controls?.brand_color || '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(raw) ? raw : '';
}
