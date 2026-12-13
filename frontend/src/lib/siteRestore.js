// Undo for removals — after the element is already gone.
//
// Removing something used to be a one-way door: the "Original" button lived on
// the element itself, so the moment it was hidden there was nothing left to
// click, and a page refresh made it permanent. Every removal is now recorded in
// `theme_controls.removed_items` with the removed value, and these helpers put
// it back. Pure functions: they return the next site JSON and never fetch, so
// the host saves one PUT and the undo history stays a single step.
import { getThemeControls } from './themeControls';

export const REMOVAL_CAP = 30;

/** Kinds that delete a value (as opposed to hiding an element). */
const VALUE_KINDS = ['photo', 'tile', 'list_item', 'block', 'page', 'nav', 'row'];

export function makeRemovalId() {
  return `rm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * One ledger row, normalised. Stored newest-first and capped, because the
 * ledger rides inside the same JSON the editor saves on every change.
 */
export function makeRemoval({
  kind,
  label = '',
  section = '',
  page = 'home',
  path = '',
  index = 0,
  payload = null,
} = {}) {
  return {
    id: makeRemovalId(),
    kind: String(kind || 'element'),
    label: String(label || '').slice(0, 80),
    section: String(section || '').slice(0, 40),
    page: String(page || 'home').toLowerCase().slice(0, 40),
    path: String(path || '').slice(0, 120),
    index: Math.max(0, Math.min(400, Number(index) || 0)),
    payload,
    at: new Date().toISOString(),
  };
}

/** Append an entry to the ledger (newest first, deduped, capped). */
export function withRemoval(site, entry) {
  const next = { ...(site || {}) };
  const controls = { ...(next.theme_controls || {}) };
  const rows = Array.isArray(controls.removed_items) ? controls.removed_items : [];
  // The same element removed twice (remove → restore → remove) should occupy one
  // slot, not two; a stale duplicate could restore it twice.
  const dedupeKey = `${entry.kind}|${entry.path}|${entry.index}`;
  const kept = rows.filter((row) => `${row?.kind}|${row?.path}|${row?.index}` !== dedupeKey);
  controls.removed_items = [entry, ...kept].slice(0, REMOVAL_CAP);
  next.theme_controls = controls;
  return next;
}

function withoutLedgerEntry(site, entry) {
  const next = { ...(site || {}) };
  const controls = { ...(next.theme_controls || {}) };
  const rows = Array.isArray(controls.removed_items) ? controls.removed_items : [];
  controls.removed_items = rows.filter((row) => {
    if (!row) return false;
    if (entry.id && row.id) return row.id !== entry.id;
    return `${row.kind}|${row.path}|${row.index}` !== `${entry.kind}|${entry.path}|${entry.index}`;
  });
  next.theme_controls = controls;
  return next;
}

function insertAt(list, index, value) {
  const rows = Array.isArray(list) ? [...list] : [];
  const at = Math.max(0, Math.min(rows.length, Number(index) || 0));
  rows.splice(at, 0, value);
  return rows;
}

/** `theme_controls.page_blocks.gallery` → `{ scope: 'page_blocks', key: 'gallery' }`. */
function arrayPath(path) {
  const raw = String(path || '');
  const m = /^theme_controls\.page_blocks\.([a-z0-9_]+)$/.exec(raw);
  if (m) return { scope: 'page_block', key: m[1] };
  // A custom page owns its sections: `theme_controls.pages.<i>.blocks`.
  const pm = /^theme_controls\.pages\.(\d+)\.blocks$/.exec(raw);
  if (pm) return { scope: 'page_index_blocks', key: Number(pm[1]) };
  if (raw === 'theme_controls.blocks') return { scope: 'blocks' };
  if (raw === 'theme_controls.pages') return { scope: 'pages' };
  if (raw === 'theme_controls.nav') return { scope: 'nav' };
  if (raw === 'theme_controls.lists') return { scope: 'lists' };
  const lm = /^theme_controls\.lists\.([a-z0-9_]+)$/.exec(raw);
  if (lm) return { scope: 'list', key: lm[1] };
  // Repeatable groups the site owns (stats, highlights, reviews).
  const cm = /^theme_controls\.collections\.([a-z0-9_]+)$/.exec(raw);
  if (cm) return { scope: 'collection', key: cm[1] };
  // Tenant columns the collections engine can add / remove rows on.
  if (raw === 'programs') return { scope: 'column', key: 'programs' };
  if (raw === 'faqs') return { scope: 'column', key: 'faqs' };
  if (raw === 'photos') return { scope: 'photos' };
  const hm = /^theme_controls\.(hidden_tiles|hidden_gallery)$/.exec(raw);
  if (hm) return { scope: 'hidden', key: hm[1] };
  return { scope: 'unknown' };
}

function withArray(site, target, value) {
  const next = { ...(site || {}) };
  if (target.scope === 'photos') {
    next.photos = value;
    return next;
  }
  if (target.scope === 'column') {
    next[target.key] = value;
    return next;
  }
  const controls = { ...(next.theme_controls || {}) };
  if (target.scope === 'page_block') {
    controls.page_blocks = { ...(controls.page_blocks || {}), [target.key]: value };
  } else if (target.scope === 'list') {
    controls.lists = { ...(controls.lists || {}), [target.key]: value };
  } else if (target.scope === 'collection') {
    controls.collections = { ...(controls.collections || {}), [target.key]: value };
  } else if (target.scope === 'hidden') {
    controls[target.key] = value;
  } else {
    controls[target.scope] = value;
  }
  next.theme_controls = controls;
  return next;
}

/**
 * Put one removal back.
 *
 * @param {object} site     the site JSON currently on screen
 * @param {object} entry    a row from `theme_controls.removed_items`
 * @returns {object}        the next site JSON (unchanged on an unknown entry)
 */
export function restoreEntry(site, entry) {
  if (!site || !entry || !entry.kind) return site;
  const kind = String(entry.kind);
  // A stale or unknown entry must never mutate the site — least of all wipe an
  // unrelated list because its path no longer parses.
  if (!['element', 'image', 'icon', 'row', 'section', ...VALUE_KINDS].includes(kind)) return site;
  const next = withoutLedgerEntry(site, entry);

  // A whole section was switched off (`theme_controls.sections[key] = false`).
  // Bringing it back is a pure toggle — no copy was ever deleted.
  if (kind === 'section') {
    const key = String(entry.path || '').trim().toLowerCase();
    if (!key) return next;
    const controls = { ...(next.theme_controls || {}), sections: { ...((next.theme_controls || {}).sections || {}) } };
    controls.sections[key] = true;
    next.theme_controls = controls;
    return next;
  }

  // A hidden element only needs its path dropped from `hidden_items` — the copy
  // was never destroyed, the renderer just skips it.
  if (!VALUE_KINDS.includes(kind)) {
    const path = String(entry.path || '').trim();
    if (!path) return next;
    const controls = { ...(next.theme_controls || {}) };
    const rows = Array.isArray(controls.hidden_items) ? controls.hidden_items : [];
    const kept = rows.filter(
      (row) => !(row === path || row.startsWith(`${path}.`) || path.startsWith(`${row}.`))
    );
    if (kept.length !== rows.length) {
      controls.hidden_items = kept;
      next.theme_controls = controls;
    }
    return next;
  }

  const target = arrayPath(entry.path);

  // A theme gallery tile was hidden by index — bring the index back.
  if (kind === 'tile' || target.scope === 'hidden') {
    const key = target.key || 'hidden_tiles';
    const controls = { ...(next.theme_controls || {}) };
    const value = Number(entry.payload?.index ?? entry.index ?? entry.payload);
    const rows = Array.isArray(controls[key]) ? controls[key] : [];
    controls[key] = rows.filter((row) => Number(row) !== value);
    next.theme_controls = controls;
    return next;
  }

  if (kind === 'nav') {
    const row = entry.payload && typeof entry.payload === 'object' ? entry.payload : null;
    if (!row) return next;
    const controls = { ...(next.theme_controls || {}) };
    const rows = Array.isArray(controls.nav) ? [...controls.nav] : [];
    const at = rows.findIndex((r) => r && r.id && row.id && r.id === row.id);
    if (at >= 0) {
      // A built-in link was only hidden (`visible:false`) — the row still exists.
      rows[at] = { ...rows[at], visible: true };
    } else {
      rows.splice(Math.max(0, Math.min(rows.length, Number(entry.index) || 0)), 0, row);
    }
    controls.nav = rows.map((r, i) => ({ ...r, order: i, visible: r.visible !== false }));
    next.theme_controls = controls;
    return next;
  }

  if (!entry.payload) return next;

  if (target.scope === 'unknown') return next;

  if (target.scope === 'lists') return next;

  if (target.scope === 'list') {
    const controls = { ...(next.theme_controls || {}) };
    const lists = { ...(controls.lists || {}) };
    lists[target.key] = insertAt(lists[target.key], entry.index, entry.payload);
    controls.lists = lists;
    next.theme_controls = controls;
    return next;
  }

  if (target.scope === 'collection') {
    const controls = { ...(next.theme_controls || {}) };
    const groups = { ...(controls.collections || {}) };
    groups[target.key] = insertAt(groups[target.key], entry.index, entry.payload);
    controls.collections = groups;
    next.theme_controls = controls;
    return next;
  }

  if (target.scope === 'column') {
    const rows = insertAt(next[target.key], entry.index, entry.payload);
    next[target.key] = rows;
    return next;
  }

  if (target.scope === 'photos') {
    const rows = insertAt(next.photos, entry.index, entry.payload);
    next.photos = rows;
    return next;
  }

  // Sections, pages and blocks: splice the stored row back where it was.
  const controls = { ...(next.theme_controls || {}) };
  if (target.scope === 'page_index_blocks') {
    const pages = Array.isArray(controls.pages) ? controls.pages : [];
    const at = pages.findIndex((_p, i) => i === target.key);
    if (at >= 0) {
      const row = pages[at];
      controls.pages = pages.map((p, i) =>
        i === at ? { ...p, blocks: insertAt(row?.blocks, entry.index, entry.payload) } : p
      );
    }
    next.theme_controls = controls;
    return next;
  }
  if (target.scope === 'page_block') {
    const pageBlocks = { ...(controls.page_blocks || {}) };
    pageBlocks[target.key] = insertAt(pageBlocks[target.key], entry.index, entry.payload);
    controls.page_blocks = pageBlocks;
  } else {
    const current = controls[target.scope];
    const rows = Array.isArray(current) ? current : [];
    // A page restored twice must not appear twice.
    if (kind === 'page' && entry.payload?.id && rows.some((r) => r?.id === entry.payload.id)) {
      next.theme_controls = controls;
      return next;
    }
    controls[target.scope] = insertAt(rows, entry.index, entry.payload);
  }
  next.theme_controls = controls;
  return next;
}

/** Restore every listed removal in one save (oldest first, so indexes line up). */
export function restoreAll(site) {
  const rows = getThemeControls(site).removed_items;
  let next = site;
  [...(Array.isArray(rows) ? rows : [])]
    .slice()
    .reverse()
    .forEach((entry) => {
      next = restoreEntry(next, entry);
    });
  return next;
}

/** Human summary for the Removed list: what it was, where, and how long ago. */
export function describeRemoval(entry) {
  const kind = String(entry?.kind || '');
  const fallback = {
    element: 'Element',
    image: 'Photo',
    icon: 'Icon',
    row: 'Section row',
    section: 'Section',
    photo: 'Gallery photo',
    tile: 'Gallery tile',
    list_item: 'List item',
    block: 'Added section',
    page: 'Page',
    nav: 'Menu link',
  };
  return {
    label: String(entry?.label || '').trim() || fallback[kind] || 'Element',
    section: String(entry?.section || '').trim(),
    page: String(entry?.page || '').trim(),
    when: timeAgo(entry?.at),
  };
}

function timeAgo(raw) {
  const at = Date.parse(String(raw || ''));
  if (!Number.isFinite(at)) return '';
  const mins = Math.floor((Date.now() - at) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
