import React from 'react';
import { ArrowRight, Check, ChevronLeft, ChevronRight, GripVertical, ImagePlus, Link2, Plus, Trash2 } from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import { emitEditorEvent } from '../../lib/editorBus';
import { postToParent } from '../../lib/inlineEditor';
import useSiteInlineEdit from './useSiteInlineEdit';
import { getThemeControls } from '../../lib/themeControls';
import { nextIconName } from '../../lib/siteIcons';
import SiteIconPicker, { IconGlyph } from './SiteIconPicker';
import { SECTION_COLOR_TOKENS, SECTION_FONT_TOKENS, sectionStyle } from '../../lib/siteFonts';

// Client-added sections ("Add section" in the visual editor). Rendered by every
// theme just above the footer, so one block library works for all categories.
// Each block is a real, editable piece of the page — not a placeholder.

const head = 'text-2xl sm:text-3xl font-black tracking-tight';
const sub = 'mt-3 text-sm sm:text-[15px] leading-relaxed opacity-80 max-w-2xl';

function BlockShell({ block, index, total, children, pal, tight = false, onMove, onMoveTo, onRemove }) {
  const { editMode } = useSiteInlineEdit();
  const [over, setOver] = React.useState(false);
  return (
    <section
      data-edit-block={index}
      onDragOver={(e) => {
        if (!editMode) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!editMode) return;
        e.preventDefault();
        setOver(false);
        const raw = String(e.dataTransfer.getData('text/plain') || '');
        if (!raw.startsWith('block:')) return;
        const from = Number(raw.slice(6));
        if (Number.isInteger(from) && from !== index) onMoveTo?.(from, index);
      }}
      className={`relative ${tight ? '' : 'max-w-7xl mx-auto px-5 sm:px-8 py-14'} ${
        block.color && block.color !== 'inherit' ? 'sec-tone' : ''
      } ${block.font && block.font !== 'inherit' && block.font !== 'theme' ? 'sec-font' : ''} ${
        over ? 'ring-2 ring-orange-400 ring-inset' : ''
      }`}
      style={{
        backgroundColor: block.tone === 'dark' ? pal?.s700 : undefined,
        ...(sectionStyle(block, pal) || {}),
      }}
    >
      {editMode && (
        <div data-edit-ui="1" className="absolute right-2 top-2 z-20 flex items-center gap-1 rounded-lg bg-[#0f172a]/90 p-1 text-white shadow-lg">
          <span
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', `block:${index}`);
            }}
            title="Drag to reorder this section"
            className="cursor-grab px-1 text-[9px] font-bold uppercase tracking-wider opacity-80 active:cursor-grabbing"
          >
            <GripVertical className="inline w-3 h-3" /> Section {index + 1}
          </span>
          <button type="button" onClick={() => onMove(-1)} disabled={index === 0} title="Move up" className="px-1.5 py-0.5 rounded text-[10px] font-bold hover:bg-white/20 disabled:opacity-30">↑</button>
          <button type="button" onClick={() => onMove(1)} disabled={index >= total - 1} title="Move down" className="px-1.5 py-0.5 rounded text-[10px] font-bold hover:bg-white/20 disabled:opacity-30">↓</button>
          <button type="button" onClick={onRemove} title="Remove this section" className="px-1.5 py-0.5 rounded hover:bg-red-500"><Trash2 className="w-3 h-3" /></button>
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * Horizontal, swipeable track (touch + arrows + dots). No library: scroll-snap
 * does the heavy lifting, so it stays fast on a school's low-end phones.
 */
function CarouselTrack({ children, ink, center = false }) {
  const ref = React.useRef(null);
  const [active, setActive] = React.useState(0);
  const count = React.Children.count(children);

  const step = () => {
    const first = ref.current?.children?.[0];
    return first ? first.getBoundingClientRect().width + 16 : 288;
  };
  const go = (dir) => ref.current?.scrollBy({ left: dir * step(), behavior: 'smooth' });
  const jump = (i) => ref.current?.scrollTo({ left: i * step(), behavior: 'smooth' });
  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const next = Math.round(el.scrollLeft / step());
    setActive(Math.min(count - 1, Math.max(0, next)));
  };

  const arrow =
    'flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-slate-300 hover:text-slate-900';

  return (
    <div className="mt-7">
      <div className="mb-3 flex items-center justify-end gap-2">
        <button type="button" aria-label="Previous slide" onClick={() => go(-1)} className={arrow}>
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Next slide" onClick={() => go(1)} className={arrow}>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div
        ref={ref}
        onScroll={onScroll}
        className={`flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          center ? 'snap-center justify-center' : ''
        }`}
      >
        {children}
      </div>
      {count > 1 ? (
        <div className="mt-2 flex justify-center gap-1.5">
          {Array.from({ length: count }).map((_v, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              onClick={() => jump(i)}
              className={`h-1.5 rounded-full transition-all ${i === active ? 'w-5' : 'w-1.5'}`}
              style={{ background: i === active ? ink : '#cbd5e1' }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Photo slot: click to upload, hover to change, ✕ to remove (edit mode only). */
function PhotoTile({ value, onFile, onRemove, className = '', label = 'Upload a photo', children }) {
  const inputRef = React.useRef(null);
  return (
    <div className={`group/photo relative overflow-hidden ${className}`}>
      {value ? (
        <img src={resolveMediaUrl(value)} alt="" className="h-full w-full object-cover" />
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex h-full w-full flex-col items-center justify-center gap-1 border-2 border-dashed border-orange-300 bg-orange-50/50 text-[10px] font-bold text-orange-600"
        >
          <ImagePlus className="h-4 w-4" /> {label}
        </button>
      )}
      {value ? (
        <button
          type="button"
          title="Change photo"
          onClick={() => inputRef.current?.click()}
          className="absolute right-1 top-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-bold text-white opacity-0 transition group-hover/photo:opacity-100"
        >
          Change
        </button>
      ) : null}
      {value && onRemove ? (
        <button
          type="button"
          title="Remove photo"
          onClick={onRemove}
          className="absolute left-1 top-1 rounded bg-red-600/90 p-0.5 text-white opacity-0 transition group-hover/photo:opacity-100"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      ) : null}
      {children}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export function InsertSlot({ before = '', label = '' }) {
  const { editMode } = useSiteInlineEdit();
  const [over, setOver] = React.useState(false);
  if (!editMode) return null;
  const kindFrom = (e) => {
    const raw = String(e.dataTransfer.getData('text/plain') || '');
    return raw.startsWith('element:') ? raw.slice(8) : '';
  };
  return (
    <div
      data-insert-slot={before}
      data-insert-label={label}
      className="max-w-7xl mx-auto px-5 sm:px-8"
    >
      <div
        className={`group relative flex h-7 items-center justify-center rounded-md transition ${
          over ? 'bg-orange-100 ring-2 ring-orange-300' : ''
        }`}
        onDragOver={(e) => {
          if (!String(e.dataTransfer.types || '').includes('text/plain')) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          const kind = kindFrom(e);
          if (!kind) return;
          e.preventDefault();
          setOver(false);
          emitEditorEvent('add-block', { before, kind });
        }}
      >
        <span className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-orange-300/60" />
        <button
          type="button"
          onClick={() => emitEditorEvent('add-block', { before })}
          title={label ? `Add a new section above ${label}` : 'Add a new section here'}
          className="relative rounded-full border border-orange-300 bg-white px-2.5 py-0.5 text-[10px] font-bold text-orange-600 opacity-70 shadow-sm transition hover:bg-orange-50 hover:opacity-100"
        >
          <Plus className="inline w-3 h-3" /> Add section here
        </button>
      </div>
    </div>
  );
}

export default function CustomBlocks({ w = {}, pal = {}, before = '', anchor = '', rows = null, path = 'theme_controls.blocks' }) {  const controls = getThemeControls(w);
  const all = Array.isArray(rows) ? rows : Array.isArray(controls.blocks) ? controls.blocks : [];
  const { ed, editMode } = useSiteInlineEdit(w);
  // Each section remembers the theme section it should sit above (`before`), so
  // a client can insert a block between Hero and Programmes — not just at the end.
  const entries = all
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => String(block?.before || '') === String(anchor));
  if (!entries.length && (anchor || !editMode)) return null;

  const ink = pal?.s600 || '#1e3a8a';
  const deep = pal?.s700 || ink;
  const dark = 'bg-white';

  const addItem = (index, items) =>
    postToParent({
      action: 'update',
      key: `${path}.${index}.items`,
      value: [...(items || []), 'New item'],
    });

  // One write per change: rows + their icons travel together, so a save can
  // never leave an icon pointing at the wrong card.
  const saveBlock = (index, patch) => {
    const row = all[index];
    if (!row) return;
    postToParent({ action: 'update', key: `${path}.${index}`, value: { ...row, ...patch } });
  };

  const removeItem = (block, index, items, itemIndex) => {
    const patch = { items: (items || []).filter((_v, i) => i !== itemIndex) };
    if (Array.isArray(block.item_icons) && block.item_icons.length) {
      patch.item_icons = block.item_icons.filter((_v, i) => i !== itemIndex);
    }
    saveBlock(index, patch);
  };

  const readCategory = () =>
    document.querySelector('[data-site-category]')?.getAttribute('data-site-category') || 'school';

  // Each row owns its icon, chosen by name — the client never needs artwork.
  const iconRows = (block, items) =>
    items.map((_v, i) => String((Array.isArray(block.item_icons) && block.item_icons[i]) || ''));

  const setItemIcon = (block, index, i, name) => {
    const rows = iconRows(block, Array.isArray(block.items) ? block.items : []);
    rows[i] = name;
    saveBlock(index, { item_icons: rows });
  };

  /** Add a card with the next unused icon, so a new row is never blank. */
  const addCard = (block, index) => {
    const items = Array.isArray(block.items) ? block.items : [];
    const icons = iconRows(block, items);
    saveBlock(index, {
      items: [...items, 'New item'],
      item_icons: [...icons, nextIconName(readCategory(), icons)],
    });
  };

  const saveBlocks = (rows) => postToParent({ action: 'update', key: path, value: rows });

  /** Upload a photo straight into a block slot (slider slide, gallery tile). */
  const uploadPhoto = (index, group, slot, file) => {
    if (!file) return;
    postToParent({ action: 'image-file', key: `${path}.${index}.${group}.${slot}`, file });
  };

  /** Save an image list without losing captions / other slides' photos. */
  const setImages = (index, images) => saveBlock(index, { images });

  /** Embeddable link for a video block (YouTube, Vimeo, or a direct file). */
  const videoEmbed = (raw) => {
    const url = String(raw || '').trim();
    if (!url) return '';
    const yt = /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{6,})/.exec(url);
    if (yt) return `https://www.youtube.com/embed/${yt[1]}`;
    const vm = /vimeo\.com\/(?:video\/)?(\d{4,})/.exec(url);
    if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
    return /^https?:\/\//.test(url) ? url : '';
  };
  const blockProps = (index) => ({
    block: all[index],
    index,
    total: all.length,
    pal,
    onMove: (delta) => {
      const to = index + delta;
      if (to < 0 || to >= all.length) return;
      const rows = [...all];
      [rows[index], rows[to]] = [rows[to], rows[index]];
      saveBlocks(rows);
    },
    onMoveTo: (from, to) => {
      if (from == null || to == null || from === to) return;
      const rows = [...all];
      const [row] = rows.splice(from, 1);
      rows.splice(to, 0, row);
      saveBlocks(rows);
    },
    onRemove: () => saveBlocks(all.filter((_b, i) => i !== index)),
  });

  return (
    <div
      data-custom-blocks="1"
      data-site-category={String(w.theme_category || w.category || 'school').toLowerCase()}
      data-edit-blocks={JSON.stringify(all)} data-edit-blocks-path={path}
      className={before ? `mt-0 ${before}` : ''}
    >
      {/* Per-section colour token: only text nodes are tinted, buttons keep their own colours. */}
      <style>{`
        .sec-tone :is(h1,h2,h3,h4,p,li,li span){color:var(--sec-color)}
        .sec-tone a:not([class*="bg-"]){color:var(--sec-color)}
        .sec-font :is(h1,h2,h3,h4,p,li,li span){font-family:var(--sec-font) !important}
      `}</style>
      {entries.map(({ block, index }) => {
        const key = `${path}.${index}`;
        const title = ed(`${key}.title`, block.title || '', 'text');
        const body = ed(`${key}.body`, block.body || '', 'longtext');
        const kicker = block.kicker ? ed(`${key}.kicker`, block.kicker) : null;
        const items = Array.isArray(block.items) ? block.items : [];

        if (block.kind === 'banner') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div className="px-4 py-3 text-center text-[12px] font-semibold text-white" style={{ backgroundColor: ink }}>
                {body}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'cta') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="rounded-3xl px-6 sm:px-12 py-10 text-white" style={{ backgroundColor: deep }}>
                <div className="max-w-3xl">
                  <h2 className={head}>{title}</h2>
                  <p className={sub}>{body}</p>
                  <a
                    href={block.cta_href || '#contact'}
                    className="mt-6 inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-bold"
                    style={{ backgroundColor: '#fff', color: deep }}
                  >
                    {ed(`${key}.cta_label`, block.cta_label || 'Get started')} <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'stats') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div
                data-edit-list={`${path}.${index}.items`}
                data-edit-list-items={JSON.stringify(items)}
                data-edit-list-label={`${block.title || 'Number strip'} • stats`}
                className="grid grid-cols-2 sm:grid-cols-4 gap-4"
              >
                {items.map((item, i) => (
                  <div key={i} className="relative rounded-2xl border border-slate-200 px-4 py-5 text-center">
                    <div className="text-xl font-black" style={{ color: ink }}>{ed(`${key}.items.${i}`, item)}</div>
                    {editMode && (
                      <button
                        type="button"
                        title="Remove this item"
                        onClick={() => removeItem(block, index, items, i)}
                        className="absolute right-1 top-1 rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
                {editMode && (
                  <button
                    type="button"
                    onClick={() => addItem(index, items)}
                    className="rounded-2xl border-2 border-dashed border-orange-300 px-4 py-5 text-[11px] font-bold text-orange-600 hover:bg-orange-50"
                  >
                    <Plus className="inline w-3 h-3" /> Add stat
                  </button>
                )}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'cards' || block.kind === 'list') {
          const isCards = block.kind === 'cards';
          const icons = isCards ? iconRows(block, items) : [];
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="text-center sm:text-left">
                <h2 className={`${head} text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
              </div>
              <div
                data-edit-list={`${path}.${index}.items`}
                data-edit-list-items={JSON.stringify(items)}
                data-edit-list-label={`${block.title || 'Section'} • points`}
                className={isCards ? 'mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3' : 'mt-6 grid gap-2.5 sm:grid-cols-2'}
              >
                {items.map((item, i) => (
                  <div
                    key={i}
                    className={
                      isCards
                        ? 'relative rounded-2xl border border-slate-200 bg-white px-5 py-5 text-sm font-semibold text-slate-800 shadow-sm'
                        : 'flex items-start gap-2 text-sm text-slate-700'
                    }
                  >
                    {isCards ? (
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <span
                          className="flex h-9 w-9 items-center justify-center rounded-full"
                          style={{ background: `${ink}14`, color: ink }}
                        >
                          <IconGlyph name={icons[i]} className="h-4 w-4" />
                        </span>
                        {editMode ? (
                          <SiteIconPicker
                            value={icons[i]}
                            title="Choose this card’s icon"
                            onPick={(name) => setItemIcon(block, index, i, name)}
                          />
                        ) : null}
                      </div>
                    ) : (
                      <Check className="mt-0.5 w-4 h-4 shrink-0" style={{ color: ink }} />
                    )}
                    <span className="flex-1">{ed(`${key}.items.${i}`, item, 'text')}</span>
                    {editMode && (
                      <button
                        type="button"
                        title="Remove this item"
                        onClick={() => removeItem(block, index, items, i)}
                        className="absolute bottom-1 right-1 shrink-0 rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
                {editMode && (
                  <button
                    type="button"
                    onClick={() => (isCards ? addCard(block, index) : addItem(index, items))}
                    className="rounded-2xl border-2 border-dashed border-orange-300 px-4 py-4 text-[11px] font-bold text-orange-600 hover:bg-orange-50"
                  >
                    <Plus className="inline w-3 h-3" /> Add {isCards ? 'card' : 'point'}
                  </button>
                )}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'carousel') {
          const icons = iconRows(block, items);
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className={`${head} text-slate-900`}>{title}</h2>
                  {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
                </div>
              </div>
              <CarouselTrack ink={ink}>
                {items.map((item, i) => (
                  <div
                    key={i}
                    data-edit-list={`${path}.${index}.items`}
                    data-edit-list-items={JSON.stringify(items)}
                    data-edit-list-label={`${block.title || 'Carousel'} • slides`}
                    className="relative w-[264px] shrink-0 snap-start rounded-2xl border border-slate-200 bg-white px-5 py-5 text-sm font-semibold text-slate-800 shadow-sm"
                  >
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span
                        className="flex h-9 w-9 items-center justify-center rounded-full"
                        style={{ background: `${ink}14`, color: ink }}
                      >
                        <IconGlyph name={icons[i]} className="h-4 w-4" />
                      </span>
                      {editMode ? (
                        <SiteIconPicker
                          value={icons[i]}
                          title="Choose this slide’s icon"
                          onPick={(name) => setItemIcon(block, index, i, name)}
                        />
                      ) : null}
                    </div>
                    <span className="block">{ed(`${key}.items.${i}`, item, 'text')}</span>
                    {editMode && (
                      <button
                        type="button"
                        title="Remove this slide"
                        onClick={() => removeItem(block, index, items, i)}
                        className="absolute bottom-1 right-1 rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
                {editMode && (
                  <button
                    type="button"
                    onClick={() => addCard(block, index)}
                    className="w-[264px] shrink-0 snap-start rounded-2xl border-2 border-dashed border-orange-300 py-5 text-[11px] font-bold text-orange-600 hover:bg-orange-50"
                  >
                    <Plus className="inline w-3 h-3" /> Add slide
                  </button>
                )}
              </CarouselTrack>
            </BlockShell>
          );
        }

        if (block.kind === 'icons') {
          const icons = iconRows(block, items);
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              {block.title ? (
                <div className="text-center">
                  <h2 className={`${head} text-slate-900`}>{title}</h2>
                </div>
              ) : null}
              <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {items.map((item, i) => (
                  <div
                    key={i}
                    className="relative flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-5 text-center shadow-sm"
                  >
                    <span
                      className="flex h-11 w-11 items-center justify-center rounded-full"
                      style={{ background: `${ink}14`, color: ink }}
                    >
                      <IconGlyph name={icons[i]} className="h-5 w-5" />
                    </span>
                    <span className="text-[12px] font-semibold text-slate-800">
                      {ed(`${key}.items.${i}`, item, 'text')}
                    </span>
                    {editMode ? (
                      <div className="absolute right-1 top-1 flex items-center gap-0.5">
                        <SiteIconPicker
                          value={icons[i]}
                          title="Choose this icon"
                          onPick={(name) => setItemIcon(block, index, i, name)}
                        />
                        <button
                          type="button"
                          title="Remove this icon"
                          onClick={() => removeItem(block, index, items, i)}
                          className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
                {editMode ? (
                  <button
                    type="button"
                    onClick={() => addCard(block, index)}
                    className="rounded-2xl border-2 border-dashed border-orange-300 px-4 py-5 text-[11px] font-bold text-orange-600 hover:bg-orange-50"
                  >
                    <Plus className="inline w-3 h-3" /> Add icon
                  </button>
                ) : null}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'slider') {
          const images = Array.isArray(block.images) ? block.images : [];
          const rowsToShow = images.length ? images : editMode ? [''] : [];
          if (!rowsToShow.length) return null;
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              {block.title ? (
                <div className="px-1">
                  <h2 className={`${head} text-slate-900`}>{title}</h2>
                  {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
                </div>
              ) : null}
              <CarouselTrack ink={ink} center>
                {rowsToShow.map((img, i) => (
                  <div
                    key={i}
                    className="relative w-[86vw] max-w-[720px] shrink-0 snap-center overflow-hidden rounded-2xl bg-slate-100 shadow-sm sm:w-[640px]"
                  >
                    <PhotoTile
                      value={img}
                      label="Upload a slide photo"
                      className="aspect-[16/10] w-full sm:aspect-[16/7]"
                      onFile={(file) => uploadPhoto(index, 'images', i, file)}
                      onRemove={
                        images.length > 1 ? () => setImages(index, images.filter((_v, k) => k !== i)) : null
                      }
                    >
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 via-black/20 to-transparent px-4 pb-3 pt-10 text-white">
                        <p className="pointer-events-auto text-sm font-bold drop-shadow">
                          {ed(`${key}.items.${i}`, items[i] || '', 'text')}
                        </p>
                      </div>
                    </PhotoTile>
                  </div>
                ))}
                {editMode ? (
                  <button
                    type="button"
                    onClick={() => setImages(index, [...images, ''])}
                    className="flex w-[220px] shrink-0 snap-center flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-orange-300 aspect-[16/10] text-[11px] font-bold text-orange-600 hover:bg-orange-50 sm:aspect-[16/7]"
                  >
                    <Plus className="h-4 w-4" /> Add slide
                  </button>
                ) : null}
              </CarouselTrack>
            </BlockShell>
          );
        }

        if (block.kind === 'gallery') {
          const images = Array.isArray(block.images) ? block.images : [];
          if (!images.length && !editMode) return null;
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="text-center sm:text-left">
                <h2 className={`${head} text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
              </div>
              <div className="mt-7 grid gap-3 grid-cols-2 sm:grid-cols-3">
                {images.map((img, i) => (
                  <PhotoTile
                    key={i}
                    value={img}
                    label="Upload a photo"
                    className="aspect-[4/3] w-full rounded-2xl border border-slate-200"
                    onFile={(file) => uploadPhoto(index, 'images', i, file)}
                    onRemove={() => setImages(index, images.filter((_v, k) => k !== i))}
                  />
                ))}
                {editMode ? (
                  <button
                    type="button"
                    onClick={() => setImages(index, [...images, ''])}
                    className="flex aspect-[4/3] w-full items-center justify-center rounded-2xl border-2 border-dashed border-orange-300 text-[11px] font-bold text-orange-600 hover:bg-orange-50"
                  >
                    <Plus className="inline w-3 h-3" /> Add photo
                  </button>
                ) : null}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'video') {
          const src = videoEmbed(block.video_url);
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="mx-auto max-w-4xl text-center">
                <h2 className={`${head} text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} mx-auto text-slate-600`}>{body}</p> : null}
                {editMode ? (
                  <div className="mx-auto mt-4 flex max-w-md items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5">
                    <Link2 className="h-3 w-3 shrink-0 text-slate-400" />
                    <input
                      defaultValue={block.video_url || ''}
                      placeholder="Paste a YouTube or Vimeo link"
                      onBlur={(e) => saveBlock(index, { video_url: e.target.value.trim() })}
                      className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                ) : null}
                <div className="mt-6 aspect-video overflow-hidden rounded-2xl bg-slate-900">
                  {src ? (
                    <iframe src={src} title={block.title || 'Video'} allowFullScreen className="h-full w-full" />
                  ) : (
                    <div data-edit-ui="1" className="flex h-full items-center justify-center px-6 text-center text-[11px] font-semibold text-slate-400">
                      {editMode ? 'Paste a video link above — it plays right here.' : 'Video coming soon.'}
                    </div>
                  )}
                </div>
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'table') {
          const headers = Array.isArray(block.headers) ? block.headers : [];
          const bodyRows = Array.isArray(block.rows) ? block.rows : [];
          const cols = Math.max(headers.length, ...bodyRows.map((r) => (Array.isArray(r) ? r.length : 0)), 1);

          const setTable = (patch) => saveBlock(index, patch);
          const addRow = () => setTable({ rows: [...bodyRows.map((r) => [...r]), Array.from({ length: cols }, () => '')] });
          const addCol = () => setTable({
            headers: [...headers, 'New column'],
            rows: bodyRows.map((r) => [...r, '']),
          });
          const removeRow = (r) => setTable({ rows: bodyRows.filter((_v, i) => i !== r) });
          const removeCol = (c) => {
            if (cols <= 1) return;
            setTable({
              headers: headers.filter((_v, i) => i !== c),
              rows: bodyRows.map((r) => (Array.isArray(r) ? r : []).filter((_v, i) => i !== c)),
            });
          };

          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="max-w-4xl">
                <h2 className={`${head} text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}

                {editMode ? (
                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={addRow}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:border-orange-400 hover:text-orange-600"
                    >
                      <Plus className="h-3 w-3" /> Row
                    </button>
                    <button
                      type="button"
                      onClick={addCol}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-bold text-slate-700 hover:border-orange-400 hover:text-orange-600"
                    >
                      <Plus className="h-3 w-3" /> Column
                    </button>
                    <span data-edit-ui="1" className="ml-auto text-[9px] font-semibold text-slate-400">
                      Click any cell to type • × removes a row or column
                    </span>
                  </div>
                ) : null}

                <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full min-w-[420px] border-collapse text-left text-[13px]">
                    <thead>
                      <tr style={{ backgroundColor: `${ink}12` }}>
                        {(headers.length ? headers : Array.from({ length: cols }, () => '')).map((cell, c) => (
                          <th
                            key={c}
                            className="relative border-b border-slate-200 px-3 py-2.5 text-[11px] font-black uppercase tracking-wider"
                            style={{ color: ink }}
                          >
                            <span className="block pr-4">
                              {ed(`${key}.headers.${c}`, cell || '', 'text')}
                            </span>
                            {editMode && cols > 1 ? (
                              <button
                                type="button"
                                title="Remove this column"
                                onClick={() => removeCol(c)}
                                className="absolute right-1 top-1 rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-2.5 w-2.5" />
                              </button>
                            ) : null}
                          </th>
                        ))}
                        {editMode ? <th className="w-6 border-b border-slate-200" /> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {bodyRows.map((row, r) => (
                        <tr key={r} className="border-b border-slate-100 last:border-0 odd:bg-slate-50/60">
                          {Array.from({ length: cols }).map((_v, c) => (
                            <td key={c} className="px-3 py-2.5 text-slate-700">
                              {ed(
                                `${key}.rows.${r}.${c}`,
                                (Array.isArray(row) && row[c]) || '',
                                'text'
                              )}
                            </td>
                          ))}
                          {editMode ? (
                            <td className="px-1 text-center">
                              <button
                                type="button"
                                title="Remove this row"
                                onClick={() => removeRow(r)}
                                className="rounded p-0.5 text-slate-300 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                      {!bodyRows.length && editMode ? (
                        <tr>
                          <td data-edit-ui="1" colSpan={cols + 1} className="px-3 py-4 text-center text-[11px] font-semibold text-slate-400">
                            No rows yet — add the first one above.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'split') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="grid gap-8 lg:grid-cols-2 items-center">
                <div>
                  {kicker}
                  <h2 className={`${head} mt-2 text-slate-900`}>{title}</h2>
                  <p className={`${sub} text-slate-600`}>{body}</p>
                </div>
                <div className="relative">
                  {block.image ? (
                    <img src={resolveMediaUrl(block.image)} alt="" className="w-full rounded-2xl object-cover aspect-[4/3]" />
                  ) : (
                    <div data-edit-ui="1" className="aspect-[4/3] rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-[11px] font-semibold text-slate-400">
                      {editMode ? 'Add an image from the Images list in the Fields panel' : ''}
                    </div>
                  )}
                </div>
              </div>
            </BlockShell>
          );
        }

        // kind === 'text' (and anything unknown): plain prose block
        return (
          <BlockShell key={block.id || index} {...blockProps(index)}>
            <div className={`${dark} max-w-3xl`}>
              {kicker}
              <h2 className={`${head} mt-2 text-slate-900`}>{title}</h2>
              <p className={`${sub} text-slate-600`}>{body}</p>
            </div>
          </BlockShell>
        );
      })}

      {editMode && (
        <div className="max-w-7xl mx-auto px-5 sm:px-8 pb-6">
          <button
            type="button"
            onClick={() => emitEditorEvent('add-block', { before: anchor })}
            className="w-full rounded-2xl border-2 border-dashed border-orange-300 py-5 text-[12px] font-bold text-orange-600 hover:bg-orange-50"
          >
            <Plus className="inline w-4 h-4" /> Add a section here (text, image + text, bullets, cards, table, CTA…)
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Sections that belong to ONE built-in page (About, Academics, Gallery…).
 *
 * Before this, every added section rendered on every page, so a "Campus Life"
 * card section added on Gallery also appeared on Home and Admissions. Home keeps
 * the original `theme_controls.blocks` (existing sites keep their sections where
 * they are); every other page gets `theme_controls.page_blocks.<page>`.
 */
export function PageBlocks({ w = {}, pal = {}, page = 'home', anchor = '' }) {
  const controls = getThemeControls(w);
  const home = !page || page === 'home';
  const rows = home
    ? Array.isArray(controls.blocks)
      ? controls.blocks
      : []
    : controls.page_blocks && Array.isArray(controls.page_blocks[page])
      ? controls.page_blocks[page]
      : [];
  const path = home ? 'theme_controls.blocks' : `theme_controls.page_blocks.${page}`;
  return <CustomBlocks w={w} pal={pal} rows={rows} path={path} anchor={anchor} />;
}

