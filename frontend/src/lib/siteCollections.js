// One registry for every repeating group a website renders.
//
// Cards, stat strips, highlights, FAQs, reviews and custom-block rows all used
// to be "whatever the theme hardcoded": a client could edit a card's text but
// never add a fifth card, and the next theme needed a brand-new feature. This
// module is the single source of truth for those groups — how many rows are
// allowed, what a blank row looks like, and how a row is named in the editor —
// so Add / Remove / Duplicate / Reorder work the same on every theme, existing
// or new, and on both the theme template and a live tenant site.

/** `kind: 'strings'` groups are plain string arrays; everything else is objects. */
export const COLLECTION_GROUPS = {
  programmes: {
    label: 'Cards',
    one: 'Card',
    hint: 'Services, courses or programmes',
    min: 0,
    max: 16,
    blank: { title: '', description: '', category: '', meta: '' },
  },
  faqs: {
    label: 'FAQs',
    one: 'Question',
    hint: 'Questions visitors ask',
    min: 0,
    max: 16,
    blank: { question: '', answer: '' },
  },
  stats: {
    label: 'Numbers',
    one: 'Number',
    hint: 'The stat strip numbers',
    min: 0,
    max: 8,
    blank: { value: '', label: '' },
  },
  highlights: {
    label: 'Highlights',
    one: 'Highlight',
    hint: 'The short bullet points',
    min: 0,
    max: 8,
    kind: 'strings',
    blank: '',
  },
  reviews: {
    label: 'Reviews',
    one: 'Review',
    hint: 'Customer / parent quotes',
    min: 0,
    max: 12,
    blank: { name: '', role: '', rating: 5, message: '' },
  },
  features: {
    label: 'Feature ticks',
    one: 'Feature',
    hint: 'Tick-list rows',
    min: 0,
    max: 12,
    kind: 'strings',
    blank: '',
  },
};

export function collectionMeta(group) {
  return (
    COLLECTION_GROUPS[String(group || '')] || {
      label: String(group || 'Rows').replace(/_/g, ' '),
      one: 'Row',
      hint: '',
      min: 0,
      max: 16,
      blank: { title: '', body: '' },
    }
  );
}

const isStrings = (group) => collectionMeta(group).kind === 'strings';

/** A brand-new row for `group` (strings stay strings, objects stay objects). */
export function blankRow(group, label = '') {
  if (isStrings(group)) return String(label || 'New point');
  const meta = collectionMeta(group);
  const row = { ...(meta.blank || {}) };
  // The tenant-column writers drop a row whose primary text is empty
  // (`programs.title`, `faqs.question` need content to persist), so a new row
  // starts with a visible placeholder the client overwrites. Without this the
  // "+ Add" tile would save nothing and the row would vanish on reload.
  const primary = {
    programmes: 'title',
    faqs: 'question',
    reviews: 'name',
    team: 'name',
    stats: 'value',
  }[group];
  if (primary && !String(row[primary] || '').trim()) {
    row[primary] = label || `New ${meta.one.toLowerCase()}`;
  }
  return row;
}

/**
 * Rows the page should render.
 *
 * `saved` is the override stored by the editor (theme content array or
 * `theme_controls.collections.<group>`); `defaults` is whatever the theme or the
 * tenant row already had. A saved array wins outright, which is what makes
 * "materialise on first edit" safe: nothing is copied until the client actually
 * adds, removes or reorders a row.
 */
export function resolveCollection(group, saved, defaults = []) {
  if (Array.isArray(saved)) return saved;
  return Array.isArray(defaults) ? defaults : [];
}

/** Human name for one row, used by the "Cards & rows" panel and the ledger. */
export function collectionLabel(group, row, index = 0) {
  const n = Number(index) + 1;
  if (isStrings(group)) {
    const text = String(row || '').trim();
    return text ? text.slice(0, 60) : `Point ${n}`;
  }
  const r = row && typeof row === 'object' ? row : {};
  const text =
    r.title || r.question || r.name || r.label || r.value || r.message || r.body || '';
  return String(text || '').trim().slice(0, 60) || `${collectionMeta(group).one} ${n}`;
}

export function addRow(group, rows = []) {
  const meta = collectionMeta(group);
  const next = [...(Array.isArray(rows) ? rows : []), blankRow(group)];
  return next.slice(0, meta.max);
}

export function removeRow(rows = [], index = 0) {
  const list = Array.isArray(rows) ? rows : [];
  return list.filter((_row, i) => i !== Number(index));
}

export function duplicateRow(group, rows = [], index = 0) {
  const meta = collectionMeta(group);
  const list = Array.isArray(rows) ? rows : [];
  const row = list[Number(index)];
  if (row == null) return list;
  const copy = isStrings(group) ? String(row) : { ...row };
  const next = [...list];
  next.splice(Number(index) + 1, 0, copy);
  return next.slice(0, meta.max);
}

export function moveRow(rows = [], from = 0, to = 0) {
  const list = Array.isArray(rows) ? [...rows] : [];
  const a = Number(from);
  const b = Number(to);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return list;
  if (a < 0 || b < 0 || a >= list.length || b >= list.length || a === b) return list;
  const [row] = list.splice(a, 1);
  list.splice(b, 0, row);
  return list;
}

/** Rows the editor can add before hitting the group's cap. */
export function canAddRow(group, rows = []) {
  const meta = collectionMeta(group);
  return (Array.isArray(rows) ? rows.length : 0) < meta.max;
}

/** Rows the editor can remove without dropping below the group's floor. */
export function canRemoveRow(group, rows = []) {
  const meta = collectionMeta(group);
  return (Array.isArray(rows) ? rows.length : 0) > meta.min;
}
