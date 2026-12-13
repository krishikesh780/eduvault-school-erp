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

/**
 * Whole-row hidden paths.
 *
 * `theme_controls.hidden_items` uses logical paths (`stats.1`, `hero_title`).
 * A path like `programs.3` (or `programs.3.title`) points at a whole row, and
 * because the number is an array INDEX it goes stale the moment a row is added,
 * removed or moved — which is how removing a blank card used to blank a card
 * full of content instead. These helpers keep those indexes in step.
 */
export function rowPathGroup(path) {
  const match = /^([a-z_]{2,24})\.(\d{1,3})$/.exec(String(path || '').trim());
  return match ? { group: match[1], index: Number(match[2]) } : null;
}

/** True when `path` addresses a whole row rather than a single field. */
export const isRowPath = (path) => Boolean(rowPathGroup(path));

const shiftIndex = (index, op) => {
  if (!op) return index;
  const n = Number(index);
  if (!Number.isInteger(n)) return index;
  if (op.type === 'remove') {
    if (n === op.index) return -1;
    return n > op.index ? n - 1 : n;
  }
  if (op.type === 'insert') return n >= op.index ? n + 1 : n;
  if (op.type === 'duplicate') return n > op.index ? n + 1 : n;
  if (op.type === 'move') {
    if (n === op.from) return op.to;
    let next = n;
    if (n > op.from) next -= 1;
    if (next >= op.to) next += 1;
    return next;
  }
  return n;
};

/**
 * The hidden list after one structural change to `group`'s rows.
 *
 * Drops the removed row's own path and renumbers the remainder, so a saved
 * "hide card 3" can never start hiding card 2 after the client deletes a card.
 */
export function shiftHiddenPaths(hidden, group, op) {
  const base = String(group || '').trim();
  const rows = Array.isArray(hidden) ? hidden : [];
  if (!base) return [...rows];
  const out = [];
  rows.forEach((raw) => {
    const path = String(raw || '').trim();
    if (!path) return;
    if (path !== base && !path.startsWith(`${base}.`)) {
      out.push(raw);
      return;
    }
    if (path === base) return; // hiding the whole group is not a row path
    const rest = path.slice(base.length + 1);
    const head = rest.split('.')[0];
    if (!/^\d+$/.test(head)) {
      out.push(raw);
      return;
    }
    const next = shiftIndex(Number(head), op);
    if (next < 0) return;
    if (next === Number(head)) {
      out.push(raw);
      return;
    }
    out.push(`${base}.${next}${rest.slice(head.length)}`);
  });
  return out;
}

/** Indexes of `group` whose whole row is still marked hidden (legacy data). */
export function hiddenRowIndexes(hidden, group) {
  const base = String(group || '').trim();
  const out = new Set();
  if (!base) return out;
  (Array.isArray(hidden) ? hidden : []).forEach((raw) => {
    const path = String(raw || '').trim();
    if (!path.startsWith(`${base}.`)) return;
    const head = path.slice(base.length + 1).split('.')[0];
    if (/^\d+$/.test(head)) out.add(Number(head));
  });
  return out;
}
