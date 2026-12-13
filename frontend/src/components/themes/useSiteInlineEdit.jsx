import React from 'react';
import { ChevronDown, ChevronUp, Copy, Plus, Trash2 } from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import { fieldLabel, isInlineEditContext, postToParent } from '../../lib/inlineEditor';
import { isPathHidden, sectionTitle, txt } from '../../lib/themeControls';
import { sanitizeRichHtml } from '../../lib/richText';
import { ensureText, readableOn } from '../../lib/colorSafe';
import {
  canAddRow,
  canRemoveRow,
  collectionLabel,
  collectionMeta,
  duplicateRow,
  moveRow,
  removeRow,
  resolveCollection,
  addRow,
  shiftHiddenPaths,
} from '../../lib/siteCollections';

// Friendly names for repeatable lists (the Fields panel groups them by these).
const LIST_LABELS = {
  hero_bullets: 'Hero bullet points',
  footer_links: 'Footer quick links',
  footer_info: 'Footer information links',
  trust_points: 'Trust points',
  highlights: 'Highlights',
  features: 'Feature ticks',
  programmes: 'Programmes',
  amenities: 'Amenities',
  inclusions: 'What’s included',
  documents: 'Documents required',
};

const listLabel = (key) => {
  const id = String(key || '');
  if (LIST_LABELS[id]) return LIST_LABELS[id];
  return `${id.replace(/_/g, ' ')} list`.replace(/^./, (c) => c.toUpperCase());
};

// Group names for theme-content text (stats strip, highlights row…).
const CONTENT_GROUPS = {
  stats: 'Stat',
  highlights: 'Highlight',
  process: 'Step',
  team: 'Team member',
  reviews: 'Review',
  faq: 'FAQ',
  programmes: 'Programme',
};
function humanizeGroup(key) {
  const id = String(key || '');
  return CONTENT_GROUPS[id] || id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

// Rich-text overrides per editable field (`theme_controls.field_styles.<key>`).
// Bold / italic / size / colour / alignment are applied by `ed`, so any theme
// picks them up without touching its own markup.
const StyleCtx = React.createContext({});
const NO_STYLES = {};

export function FieldStylesProvider({ styles, children }) {
  const value = styles && typeof styles === 'object' ? styles : NO_STYLES;
  return <StyleCtx.Provider value={value}>{children}</StyleCtx.Provider>;
}

function styleFor(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = {};
  if (raw.b === 1) out.fontWeight = 700;
  else if (raw.b === 0) out.fontWeight = 400;
  if (raw.i === 1) out.fontStyle = 'italic';
  else if (raw.i === 0) out.fontStyle = 'normal';
  const size = Number(raw.size);
  if (size >= 10 && size <= 72) out.fontSize = `${size}px`;
  if (typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)) out.color = raw.color;
  // Paint-bucket fill: any element can carry its own background colour. A fill
  // should read like PowerPoint's, so it gets a box of its own rather than a
  // thin line-highlight behind the glyphs. The text colour is resolved against
  // that fill, so a white bucket can never leave invisible white copy.
  if (typeof raw.bg === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.bg)) {
    out.backgroundColor = raw.bg;
    out.display = 'inline-block';
    out.borderRadius = '4px';
    out.padding = '0 .28em';
    out.color = ensureText(out.color || readableOn(raw.bg), raw.bg);
  }
  if (['left', 'center', 'right'].includes(raw.align)) {
    out.display = 'inline-block';
    out.textAlign = raw.align;
  }
  return Object.keys(out).length ? out : undefined;
}

// Shared click-to-edit helpers for every public theme (AI + royal/emerald/
// crimson/indigo). Inert on a normal public visit — nothing renders differently
// for a real visitor, and the iframe can never write by itself.
export default function useSiteInlineEdit(site = null) {
  const editMode = isInlineEditContext();
  // Styles come from the site row, or from the nearest provider (shared components).
  const ctxStyles = React.useContext(StyleCtx);
  const own = site?.theme_controls?.field_styles;
  const fieldStyles = own && typeof own === 'object' ? own : ctxStyles;

  const ed = (key, value, kind = 'text', path = '', label = '') => {
    // Only plain text can be styled/wrapped; nodes pass straight through.
    if (value != null && typeof value !== 'string' && typeof value !== 'number') return value;
    // A removed element (`theme_controls.hidden_items`) stays hidden for
    // visitors and in the editor — Restore puts it back.
    if (isPathHidden(site?.theme_controls, path || key)) return null;
    const str = value == null ? '' : String(value);
    // Dots are flattened (`blocks.0.title` -> `blocks__0__title`) so a field
    // style stays one flat key instead of a nested tree on the server.
    const fsKey = String(key || '').replace(/\./g, '__');
    const raw = fieldStyles[fsKey];
    const style = styleFor(raw);
    // Selection-level formatting (Word style) is stored as sanitised HTML; the
    // plain string stays the source of truth for search, meta and every theme.
    const html = typeof raw?.html === 'string' ? sanitizeRichHtml(raw.html) : '';
    const body = html
      ? <span dangerouslySetInnerHTML={{ __html: html }} />
      : str.trim() ? str : <span className="site-edit-empty">Click to add…</span>;
    if (!editMode) return style || html ? <span style={style}>{body}</span> : value;
    return (
      <span
        data-edit-key={key}
        data-edit-kind={kind}
        data-edit-path={path || ''}
        data-edit-value={str}
        data-edit-style={JSON.stringify(raw || {})}
        className="site-edit-hit"
        title={label || fieldLabel(key)}
        style={style}
      >
        {body}
      </span>
    );
  };

  const edImg = (key) =>
    editMode ? { 'data-edit-key': key, 'data-edit-kind': 'image', 'data-edit-value': '' } : {};

  // Same, for a logo container that renders initials while no logo is uploaded.
  const edLogo = () => edImg('logo_url');

  // Any hardcoded theme text: resolves saved override → catalog default →
  // theme fallback, and becomes click-to-edit (stored in theme_controls.texts).
  const t = (controls, key, fallback = '', kind = 'text') =>
    ed(`theme_controls.texts.${key}`, txt(controls, key, fallback), kind);

  // Section headings live in theme_controls.labels.
  const ts = (controls, key, fallback = '', kind = 'text') =>
    ed(`theme_controls.labels.${key}`, sectionTitle(controls, key, fallback), kind);

  // Navbar / footer labels: one editable key per page, shared by every theme.
  const tn = (controls, id, fallback = '') => {
    const k = `nav_${String(id).replace(/[^a-z0-9]/gi, '_').toLowerCase()}`;
    return ed(`theme_controls.texts.${k}`, txt(controls, k, fallback));
  };

  /**
   * Theme-copy text: a saved override wins, otherwise the theme's own string is
   * kept. Unlike `t`, the shared school catalogue never overwrites a theme's
   * wording, so a gym/coaching theme keeps its own copy untouched.
   */
  const et = (controls, key, fallback = '', kind = 'text') => {
    const saved = controls?.texts?.[key];
    const value = saved && String(saved).trim() ? saved : fallback;
    return ed(`theme_controls.texts.${key}`, value, kind);
  };

  /** Section title with theme-safe fallback (stored in theme_controls.labels). */
  const ets = (controls, key, fallback = '', kind = 'text') => {
    const saved = controls?.labels?.[key];
    const value = saved && String(saved).trim() ? saved : fallback;
    return ed(`theme_controls.labels.${key}`, value, kind);
  };

  /**
   * Theme-content text (the design's own stats, highlights, list rows…). Those
   * strings are not columns on the website row, so the override is stored in
   * `theme_controls.texts.c_<path>`: it persists for this client only and can be
   * restored per element without touching the shared design.
   */
  const ec = (path, value, kind = 'text') => {
    const id = `c_${String(path || '').replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase()}`.slice(0, 48);
    const saved = site?.theme_controls?.texts?.[id];
    const next = saved != null && String(saved).trim() !== '' ? saved : value;
    // Friendly name for the popup: "Stats — item 1 · value".
    const parts = String(path || '').split('.');
    const group = humanizeGroup(parts[0]);
    const row = /^\d+$/.test(parts[1] || '') ? ` — item ${Number(parts[1]) + 1}` : '';
    const field = parts.length > 2 ? ` · ${parts[parts.length - 1]}` : '';
    return ed(`theme_controls.texts.${id}`, next, kind, path, `${group}${row}${field}`.trim());
  };

  // Client-uploaded icon for a slot (theme_images.icon_*), else the built-in one.
  const iconUrl = (key) => {
    const raw = site?.theme_images?.[key];
    return raw ? resolveMediaUrl(raw) : '';
  };

  /**
   * WordPress-style repeatable list (bullets, ticks, footer links…).
   * Rows live in `theme_controls.lists.<key>`; each row stays click-to-edit and
   * the editor can add / remove / reorder it without touching theme code.
   */
  const el = (controls, listKey, defaults = []) => {
    const saved = controls?.lists?.[listKey];
    const values = Array.isArray(saved) && saved.length
      ? saved.map((v) => String(v))
      : (Array.isArray(defaults) ? defaults.map((v) => String(v)) : []);
    const path = `theme_controls.lists.${listKey}`;
    const items = values.map((value, index) => ({
      key: `${path}.${index}`,
      index,
      value,
      node: ed(`${path}.${index}`, value),
    }));
    const attrs = editMode
      ? {
          'data-edit-list': path,
          'data-edit-list-label': listLabel(listKey),
          'data-edit-list-items': JSON.stringify(values),
        }
      : {};
    return { items, values, attrs, path, add: (text) => postToParent({ action: 'update', key: path, value: [...values, String(text)] }) };
  };

  /**
   * Elementor-style icon slot: click to upload / replace, click ✕ to restore.
   * `Fallback` is the built-in lucide icon shown until the client uploads art.
   */
  const icon = (key, Fallback, cls = 'w-4 h-4', box = 'w-full h-full object-contain') => {
    const url = iconUrl(key);
    const inner = url ? <img src={url} alt="" className={box} /> : <Fallback className={cls} />;
    if (!editMode) return inner;
    return (
      <span
        data-edit-key={`theme_images.${key}`}
        data-edit-kind="icon"
        data-edit-value={url}
        className="site-edit-icon"
        title={fieldLabel(`theme_images.${key}`)}
      >
        {inner}
      </span>
    );
  };

  /**
   * WordPress-style photo gallery: rows live in the site's own `photos` array,
   * so removing a tile really drops it (5 → 4) and the `+` tile uploads a new
   * one. Exposed to the editor through `data-edit-photos*` attributes.
   */
  const photoGallery = (rows = [], { path = 'photos', label = 'Gallery photos', cap = 50 } = {}) => {
    const values = (Array.isArray(rows) ? rows : [])
      .map((row) => ({ url: String(row?.url || ''), caption: String(row?.caption || '') }))
      .filter((row) => row.url);
    const attrs = editMode
      ? {
          'data-edit-photos': path,
          'data-edit-photos-label': label,
          'data-edit-photos-cap': Math.max(1, Number(cap) || 50),
          'data-edit-photos-items': JSON.stringify(values),
        }
      : {};
    return { attrs, values };
  };

  /** Upload photos into a gallery list (the parent stores + persists them). */
  const photoAdd = (path, files) => {
    const list = Array.from(files || []).filter((f) => String(f.type || '').startsWith('image/'));
    if (!list.length) return;
    postToParent({ action: 'photo-add', key: path || 'photos', files: list });
  };

  /**
   * Repeatable group — cards, stats, highlights, FAQs, reviews.
   *
   * One call gives a theme three things: the rows to render, the attributes the
   * editor panel reads, and Add / Remove / Duplicate / Reorder that write the
   * whole array back to whichever store owns it. `path` is picked by the view,
   * because a live site keeps most groups in real tenant columns
   * (`programs`, `faqs`) while a theme template keeps them in `content`.
   */
  const coll = ({ group, path, defaults = [], label = '' } = {}) => {
    const meta = collectionMeta(group);
    const saved = site?.theme_controls?.collections?.[group];
    const rows = resolveCollection(group, saved, defaults);
    const attrs = editMode
      ? {
          'data-edit-collection': String(group || ''),
          'data-edit-collection-label': label || meta.label,
          'data-edit-collection-path': String(path || ''),
          'data-edit-collection-items': JSON.stringify(rows),
          'data-edit-collection-kind': meta.kind === 'strings' ? 'strings' : 'rows',
          // Legacy whole-row hidden paths, so the panel can renumber them.
          'data-edit-collection-hidden': JSON.stringify(
            Array.isArray(site?.theme_controls?.hidden_items) ? site.theme_controls.hidden_items : []
          ),
        }
      : {};
    const commit = (nextRows, removal = null, op = null) => {
      // A structural change renumbers every later row, so the hidden paths move
      // with it in the SAME message. Without this, removing a blank card hid a
      // card full of content on the next render.
      const current = site?.theme_controls?.hidden_items;
      const hidden =
        op && Array.isArray(current) && current.length
          ? [String(group || ''), String(path || '').split('.')[0]]
              .filter(Boolean)
              .reduce((acc, base) => shiftHiddenPaths(acc, base, op), current)
          : null;
      postToParent({
        action: 'update',
        key: path,
        value: nextRows,
        removal,
        ...(hidden ? { hidden } : {}),
      });
    };

    const add = () => {
      if (!canAddRow(group, rows)) return;
      commit(addRow(group, rows), null, { type: 'insert', index: rows.length });
    };
    // A deletion carries its own undo row, so Restore can put the card back
    // after a refresh (live sites) — the array itself is already spliced.
    const remove = (index) => {
      if (!canRemoveRow(group, rows)) return;
      const row = rows[Number(index)];
      commit(
        removeRow(rows, index),
        {
          kind: 'row',
          label: collectionLabel(group, row, index),
          section: meta.label,
          path: String(path || ''),
          index: Number(index) || 0,
          payload: row ?? null,
        },
        { type: 'remove', index: Number(index) || 0 }
      );
    };
    const duplicate = (index) =>
      commit(duplicateRow(group, rows, index), null, { type: 'duplicate', index: Number(index) || 0 });
    const move = (index, delta) =>
      commit(moveRow(rows, index, Number(index) + Number(delta)), null, {
        type: 'move',
        from: Number(index) || 0,
        to: Number(index) + Number(delta),
      });

    /**
     * Rows the client removed with the old element Remove button are stored as
     * hidden index paths (`programs.3`). They are not content — a renderer must
     * skip them in BOTH modes, otherwise a visitor sees an empty card shell.
     */
    const isRowHidden = (index) => {
      const controls = site?.theme_controls;
      if (!controls) return false;
      return [String(group || ''), String(path || '').split('.')[0]]
        .filter(Boolean)
        .some((base) => isPathHidden(controls, `${base}.${index}`));
    };
    const visibleRows = rows.filter((_row, i) => !isRowHidden(i));

    // Per-row controls shown on hover (only while editing).
    const tools = (index) => {
      if (!editMode) return null;
      const n = Number(index);
      const btn =
        'flex h-5 w-5 items-center justify-center rounded-full text-white/90 hover:bg-white/20 disabled:opacity-30';
      return (
        <div
          data-collection-tools={n}
          contentEditable={false}
          className="absolute right-1 top-1 z-20 flex items-center gap-0.5 rounded-full bg-slate-900/85 px-0.5 py-0.5 opacity-0 shadow-lg transition group-hover:opacity-100 focus-within:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" title="Move earlier" disabled={n === 0} onClick={() => move(n, -1)} className={btn}>
            <ChevronUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Move later"
            disabled={n >= rows.length - 1}
            onClick={() => move(n, 1)}
            className={btn}
          >
            <ChevronDown className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={`Duplicate this ${meta.one.toLowerCase()}`}
            disabled={rows.length >= meta.max}
            onClick={() => duplicate(n)}
            className={btn}
          >
            <Copy className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={`Remove this ${meta.one.toLowerCase()}`}
            disabled={!canRemoveRow(group, rows)}
            onClick={() => remove(n)}
            className={`${btn} hover:text-rose-300`}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      );
    };

    // Dashed "add" tile that sits at the end of the grid, exactly like the
    // gallery's "Add photo" tile.
    const addTile = (className = '') => {
      if (!editMode || !canAddRow(group, rows)) return null;
      return (
        <button
          type="button"
          data-collection-add={String(group || '')}
          onClick={() => add()}
          title={`Add another ${meta.one.toLowerCase()}`}
          className={`flex min-h-[92px] flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#EE6330]/50 bg-orange-50/40 px-3 py-4 text-[#c2461c] transition hover:border-[#EE6330] hover:bg-orange-50 ${className}`}
        >
          <Plus className="h-4 w-4" />
          <span className="text-[11px] font-bold">Add {meta.one.toLowerCase()}</span>
          <span className="text-[9px] opacity-70">{visibleRows.length}/{meta.max}</span>
        </button>
      );
    };

    return {
      group,
      path,
      meta,
      rows,
      visibleRows,
      isRowHidden,
      attrs,
      add,
      remove,
      duplicate,
      move,
      tools,
      addTile,
      canAdd: editMode && canAddRow(group, rows),
      canRemove: editMode && canRemoveRow(group, rows),
    };
  };

  return { editMode, ed, edImg, edLogo, t, ts, tn, et, ets, ec, icon, iconUrl, el, coll, photoGallery, photoAdd };
}
