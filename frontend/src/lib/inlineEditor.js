// Inline (front-end) editing bridge — WordPress/Elementor style.
//
// The public site is rendered inside an <iframe> by the client's Edit Theme tab.
// Fields carry `data-edit-key`; a click opens a small editor, which posts the new
// value to the parent. The parent (authenticated console) saves through the SAME
// `/site-content` endpoint and reloads the frame — the iframe itself never writes,
// so a visitor who appends `?edit=1` cannot change anything.

export const INLINE_MSG = 'eduvia:inline-edit';

// Theme visual-schema checker bridge actions (posted on the INLINE_MSG channel).
//   schema-run    → editor rescans and replies `schema-result`.
//   schema-verify → editor verifies + saves the score, replies `schema-result`.
//   schema-result → { score, total, editable, sections, nonEditable, status? }
export const SCHEMA_ACTIONS = {
  run: 'schema-run',
  verify: 'schema-verify',
  result: 'schema-result',
};

// Standalone tab (not the console iframe) may edit only after the page has
// verified a Super Admin session. Set by ThemePreviewPage before it renders.
let standaloneEditAllowed = false;

export function setStandaloneEditAllowed(value) {
  standaloneEditAllowed = Boolean(value);
}

/** True only with `?edit=1` in the console iframe or an authorised admin tab. */
export function isInlineEditContext() {
  try {
    if (new URLSearchParams(window.location.search).get('edit') !== '1') return false;
    if (window.self !== window.top) return true;
    return standaloneEditAllowed;
  } catch {
    return false;
  }
}

export function postToParent(payload) {
  try {
    window.parent?.postMessage({ type: INLINE_MSG, ...payload }, '*');
  } catch {
    /* cross-origin parent — nothing to do */
  }
}

/**
 * Force `?edit=1` onto an internal link so navigating inside the visual editor
 * (a custom page, a menu link, the footer) never leaves edit mode.
 * External links, `mailto:` / `tel:` and bare anchors are returned untouched.
 */
export function keepEditParam(to) {
  const raw = String(to || '');
  if (!raw) return raw;
  if (/^(https?:|mailto:|tel:|javascript:|data:)/i.test(raw) || raw.startsWith('//')) return raw;
  if (raw.startsWith('#') || raw.startsWith('?')) return raw;
  const hashAt = raw.indexOf('#');
  const hash = hashAt >= 0 ? raw.slice(hashAt) : '';
  const [pathPart, query = ''] = (hashAt >= 0 ? raw.slice(0, hashAt) : raw).split('?');
  const params = new URLSearchParams(query);
  if (params.get('edit') === '1') return raw;
  params.set('edit', '1');
  return `${pathPart}?${params.toString()}${hash}`;
}

/** Immutable `a.b.0.c = value` setter used by both sides of the bridge. */
export function setPath(obj, path, value) {
  const parts = String(path || '').split('.').filter(Boolean);
  if (!parts.length) return obj;
  const root = Array.isArray(obj) ? [...obj] : { ...(obj || {}) };
  let cur = root;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const k = parts[i];
    const next = cur[k];
    cur[k] = Array.isArray(next) ? [...next] : { ...(next && typeof next === 'object' ? next : {}) };
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = value;
  return root;
}

export function getPath(obj, path) {
  return String(path || '')
    .split('.')
    .filter(Boolean)
    .reduce((acc, k) => (acc == null ? acc : acc[k]), obj);
}

const FIELD_LABELS = {
  brand_name: 'Brand / business name',
  tagline: 'Tagline (hero badge)',
  hero_title: 'Hero headline',
  hero_subtitle: 'Hero subtitle',
  about_title: 'About heading',
  about_description: 'About paragraph',
  phone: 'Phone number',
  email: 'Email',
  whatsapp: 'WhatsApp number',
  address: 'Address',
  city: 'City',
  school_hours: 'Working hours',
  logo_url: 'Logo',
  board: 'Board / authority',
  affiliation_no: 'Affiliation number',
  school_code: 'School code',
  years_excellence: 'Years of excellence',
  classes_offered: 'Classes offered',
  admission_session: 'Admission session',
  admission_notice: 'Admission notice',
  principal_message: "Leader's message",
  leader_name: "Leader's name",
  leader_designation: "Leader's role",
  leader_quote: "Leader's quote",
  leader_experience: "Leader's experience",
  leader_photo_url: "Leader's photo",
  transport_note: 'Transport note',
  google_maps_url: 'Map link',
};

const GROUP_LABELS = { programs: 'Programme', faqs: 'FAQ', gallery: 'Card' };
const FIELD_NAMES = {
  title: 'title',
  description: 'description',
  question: 'question',
  answer: 'answer',
  meta: 'price / duration',
  photo_url: 'photo',
};

const humanize = (raw) =>
  String(raw || '')
    .replace(/_/g, ' ')
    .replace(/\bcta\b/gi, 'button')
    .replace(/^./, (c) => c.toUpperCase());

export function fieldLabel(key) {
  const raw = String(key || '');
  // Repeatable list rows and client-added sections get human names.
  const listRow = /^theme_controls\.lists\.([a-z0-9_]+)\.(\d+)$/.exec(raw);
  if (listRow) return `${humanize(listRow[1])} — item ${Number(listRow[2]) + 1}`;
  const blockItem = /^theme_controls\.blocks\.(\d+)\.items\.(\d+)$/.exec(raw);
  if (blockItem) return `Section ${Number(blockItem[1]) + 1} — item ${Number(blockItem[2]) + 1}`;
  const blockField = /^theme_controls\.blocks\.(\d+)\.([a-z0-9_]+)$/.exec(raw);
  if (blockField) return `Section ${Number(blockField[1]) + 1} — ${humanize(blockField[2])}`;
  // Inline theme controls are stored under theme_controls.texts / .labels
  const base = raw.replace(/^theme_controls\.(texts|labels)\./, '');
  if (/^nav_custom_/.test(base)) return `Menu link — ${base}`;
  if (/^nav_/.test(base)) return `Navbar — ${base.replace(/^nav_/, '').replace(/_/g, ' ')}`;
  if (FIELD_LABELS[base]) return FIELD_LABELS[base];
  const parts = base.split('.');
  if (parts[0] === 'theme_images') {
    const slot = (parts[1] || '').replace(/_/g, ' ');
    if (/^icon_/.test(parts[1] || '')) return `Icon — ${slot.replace(/^icon /, '')}`;
    if (/^logo_/.test(parts[1] || '')) return `Logo — ${slot.replace(/^logo /, '')}`;
    return `Image — ${slot}`;
  }
  if (/^logo_url$/.test(base)) return 'Logo';
  if (parts.length === 3 && GROUP_LABELS[parts[0]]) {
    const name = FIELD_NAMES[parts[2]] || parts[2];
    return `${GROUP_LABELS[parts[0]]} ${Number(parts[1]) + 1} — ${name}`;
  }
  if (/^logo_url$/.test(base)) return 'Logo';
  return String(base || '').replace(/[._]/g, ' ');
}

/** Long-form fields get a textarea, everything else a single-line input. */
export function isLongField(key, kind) {
  if (kind === 'longtext') return true;
  return /(description|answer|about_|message|address|notice|quote|transport|\.body$|content)/.test(String(key || ''));
}
