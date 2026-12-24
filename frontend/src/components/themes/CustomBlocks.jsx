import React from 'react';
import {
  ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Download,
  Facebook, Globe, GripVertical, ImagePlus, Instagram, Link2, Linkedin, MapPin, MessageCircle,
  Plus, Quote, Send, Star, Trash2, Twitter, Youtube,
} from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../../api/client';
import { emitEditorEvent } from '../../lib/editorBus';
import { postToParent } from '../../lib/inlineEditor';
import useSiteInlineEdit from './useSiteInlineEdit';
import { getThemeControls, inquiryPlaceholder, requiredMark } from '../../lib/themeControls';
import { nextIconName } from '../../lib/siteIcons';
import SiteIconPicker, { IconGlyph } from './SiteIconPicker';
import { SECTION_COLOR_TOKENS, SECTION_FONT_TOKENS, sectionStyle } from '../../lib/siteFonts';
import { bandColor, ensureText, readableOn } from '../../lib/colorSafe';
import { toast } from 'sonner';
import { enquiryFieldAttrs, validateEnquiryLead } from '../../lib/enquiryFormValidation';
import { showEnquiryReceivedToast } from '../../lib/enquiryUiCopy';
import EnquirySubmitSuccess, { EnquirySubmitErrorBanner } from './EnquiryFormFeedback';

// Client-added sections ("Add section" in the visual editor). Rendered by every
// theme just above the footer, so one block library works for all categories.
// Each block is a real, editable piece of the page — not a placeholder.

const head = 'text-2xl sm:text-3xl font-black tracking-tight';
const sub = 'mt-3 text-sm sm:text-[15px] leading-relaxed opacity-80 max-w-2xl';

function BlockShell({ block, index, total, children, pal, tight = false, onMove, onMoveTo, onRemove }) {
  const { editMode } = useSiteInlineEdit();
  const [over, setOver] = React.useState(false);
  // The paper this block actually paints. A client-chosen fill decides whether
  // the copy must be dark or light; a "dark" tone on a pale fill stays readable.
  const fill = /^#[0-9a-f]{6}$/i.test(block.bg || '') ? block.bg : '';
  const toneBg = block.tone === 'dark' ? bandColor(pal?.s700 || '#0b1220') : '';
  const paper = fill || toneBg || '#ffffff';
  const blockInk = /^#[0-9a-f]{6}$/i.test(block.ink || '')
    ? ensureText(block.ink, paper, 3)
    : '';
  // This shell only reorders sections (its own payload is `block:<index>`).
  // Adding a palette element is handled by one page-level pipeline, so a drop
  // anywhere on the page lands at the release point instead of below a section.
  return (
    <section
      data-edit-block={index}
      onDragOver={(e) => {
        if (!editMode) return;
        // `effectAllowed` is the only readable hint during dragover; a palette
        // tile is a copy, so leave those drags to the page-level pipeline.
        if (String(e.dataTransfer?.effectAllowed || '') === 'copy') return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!editMode) return;
        // Palette elements are inserted by the page-level drag pipeline; this
        // shell only reorders (so nothing lands twice).
        const raw = String(e.dataTransfer.getData('text/plain') || '');
        if (!raw.startsWith('block:')) return;
        e.preventDefault();
        setOver(false);
        const from = Number(raw.slice(6));
        if (Number.isInteger(from) && from !== index) onMoveTo?.(from, index);
      }}
      className={`relative ${tight ? '' : 'max-w-7xl mx-auto px-5 sm:px-8 py-14'} ${
        block.color && block.color !== 'inherit' ? 'sec-tone' : ''
      } ${block.font && block.font !== 'inherit' && block.font !== 'theme' ? 'sec-font' : ''} ${
        over ? 'ring-2 ring-orange-400 ring-inset' : ''
      }`}
      style={{
        backgroundColor: toneBg || fill || undefined,
        ...(sectionStyle(block, pal, '', paper) || {}),
        ...(blockInk ? { color: blockInk } : {}),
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

/** Smart photo frame: one fixed ratio for every upload, so any size (phone
    snap, wide banner, small logo) lands at the size the layout expects instead
    of stretching the page. Big photos crop-fill like a hero; sources smaller
    than their frame switch to contain so a logo stays crisp and complete.
    `ratio=""` fills the parent (PhotoTile already owns its aspect ratio). */
export function AutoPhoto({
  src,
  alt = '',
  ratio = 'aspect-[16/9]',
  maxH = '',
  position = 'relative',
  className = '',
  imgClassName = '',
  editAttrs = null,
  children,
}) {
  const [fit, setFit] = React.useState('cover');
  if (!src) return null;
  return (
    <div className={`${position} overflow-hidden bg-slate-100 ${ratio} ${maxH} ${className}`}>
      <img
        src={resolveMediaUrl(src)}
        alt={alt}
        {...(editAttrs || {})}
        loading="lazy"
        decoding="async"
        draggable={false}
        onLoad={(e) => {
          const el = e.currentTarget;
          const frame = el.parentElement?.clientWidth || el.clientWidth || 0;
          // Low-res art (a crest, a scanned slip) has no pixels to spare: show
          // all of it. Real photos fill the frame.
          setFit(el.naturalWidth && frame && el.naturalWidth < frame * 1.2 ? 'contain' : 'cover');
        }}
        className={`h-full w-full ${
          fit === 'cover' ? 'object-cover' : 'object-contain p-2'
        } ${imgClassName}`}
      />
      {children}
    </div>
  );
}

/** Photo slot: click to upload, hover to change, ✕ to remove (edit mode only). */
function PhotoTile({ value, onFile, onRemove, className = '', label = 'Upload a photo', children }) {
  const inputRef = React.useRef(null);
  return (
    <div className={`group/photo relative overflow-hidden ${className}`}>
      {value ? (
        <AutoPhoto src={value} ratio="" position="absolute inset-0" />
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
          e.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        // No insert here: the page-level pipeline resolves the release point
        // first, so a drop on this slot adds the section exactly once.
        onDrop={() => setOver(false)}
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

/**
 * Trailing "add a section" strip. It is both a button (opens the picker) and a
 * real drop target, so a palette element can be dropped at the end of the page
 * without hunting for a section row to hover.
 */
function BlockDropStrip({ before = '' }) {
  const { editMode } = useSiteInlineEdit();
  const [over, setOver] = React.useState(false);
  if (!editMode) return null;
  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 pb-6">
      <button
        type="button"
        onDragOver={(e) => {
          if (!String(e.dataTransfer?.types || '').includes('text/plain')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        // Click still opens the picker / adds at the end; a drop is inserted by
        // the page-level pipeline so it can never be added twice.
        onDrop={() => setOver(false)}
        onClick={() => emitEditorEvent('add-block', { before })}
        className={`w-full rounded-2xl border-2 border-dashed py-5 text-[12px] font-bold transition ${
          over
            ? 'border-[#EE6330] bg-orange-50 text-[#c2461c]'
            : 'border-orange-300 text-orange-600 hover:bg-orange-50'
        }`}
      >
        <Plus className="inline w-4 h-4" />{' '}
        {over ? 'Drop to add it here' : 'Add a section here (text, image + text, bullets, cards, table, CTA…)'}
      </button>
    </div>
  );
}

/** A typed list-item URL → a real href. A bare domain (`irs.gov`) gets https://
    so a non-technical client never has to know about protocols. Anything that
    is not a link (empty, `#`, plain words) returns '' and renders as text. */
function linkHref(raw) {
  const v = String(raw || '').trim();
  if (!v || v === '#') return '';
  if (/^(https?:|mailto:|tel:|sms:|\/|\.{1,2}\/)/i.test(v)) return v;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(?:[/?#].*)?$/i.test(v)) return `https://${v}`;
  return '';
}
const isExternalHref = (href) => /^(https?|mailto|tel|sms):/i.test(String(href || ''));

/** Parallel row arrays (`items`, `item_texts`, `item_values`, `images`). */const rowArr = (block, field) => (Array.isArray(block?.[field]) ? block[field] : []);

/** Per-row trash button — same look in every widget. */
function RowTrash({ onRemove, className = '' }) {
  return (
    <button
      type="button"
      title="Remove this row"
      onClick={(e) => {
        e.stopPropagation();
        onRemove();
      }}
      className={`absolute right-1 top-1 z-10 rounded bg-white/90 p-0.5 text-slate-400 shadow-sm hover:bg-red-50 hover:text-red-600 ${className}`}
    >
      <Trash2 className="h-3 w-3" />
    </button>
  );
}

/** "+ Add row" tile used by the paired widgets (FAQ, tabs, steps, pricing…). */
function AddRow({ label = 'Add row', onAdd, className = '' }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      className={`flex items-center justify-center gap-1 rounded-xl border-2 border-dashed border-orange-300 px-3 py-2 text-[11px] font-bold text-orange-600 hover:bg-orange-50 ${className}`}
    >
      <Plus className="h-3 w-3" /> {label}
    </button>
  );
}

/** FAQ / accordion: one panel open at a time. Needs local state, so it is its
    own component — keeping the block list's render chain readable. */
function AccordionBlock({ block, blockKey, ed, editMode, onRemoveRow, onAddRow, showTitle = true }) {
  const items = rowArr(block, 'items');
  const texts = rowArr(block, 'item_texts');
  const [open, setOpen] = React.useState(0);
  return (
    <div className="mt-6 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      {items.map((item, i) => {
        const isOpen = open === i;
        return (
          <div key={i} className="relative">
            <button
              type="button"
              onClick={() => setOpen(isOpen ? -1 : i)}
              className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left"
            >
              <span className="text-[13px] font-bold text-slate-900">
                {ed(`${blockKey}.items.${i}`, item || 'Add a question', 'text')}
              </span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {isOpen ? (
              <p className="px-4 pb-4 text-[13px] leading-relaxed text-slate-600">
                {ed(`${blockKey}.item_texts.${i}`, texts[i] || 'Write the answer here.', 'longtext')}
              </p>
            ) : null}
            {editMode ? <RowTrash onRemove={() => onRemoveRow(i)} /> : null}
          </div>
        );
      })}
      {editMode ? <AddRow label="Add question" onAdd={onAddRow} className="m-2" /> : null}
      {!items.length && !editMode && showTitle ? (
        <p className="px-4 py-4 text-[12px] text-slate-500">No questions yet.</p>
      ) : null}
    </div>
  );
}

/** Tabs: a label strip plus the matching panel. */
function TabsBlock({ block, blockKey, ed, editMode, onRemoveRow, onAddRow }) {
  const items = rowArr(block, 'items');
  const texts = rowArr(block, 'item_texts');
  const [active, setActive] = React.useState(0);
  const index = Math.min(active, Math.max(0, items.length - 1));
  return (
    <div className="mt-6">
      <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1.5">
        {items.map((item, i) => (
          <span key={i} className="relative">
            <button
              type="button"
              onClick={() => setActive(i)}
              className={`rounded-lg px-3 py-1.5 text-[12px] font-bold transition ${
                i === index ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {ed(`${blockKey}.items.${i}`, item || 'Tab', 'text')}
            </button>
            {editMode ? <RowTrash onRemove={() => onRemoveRow(i)} /> : null}
          </span>
        ))}
        {editMode ? <AddRow label="Add tab" onAdd={onAddRow} className="border-slate-300 px-2 py-1" /> : null}
      </div>
      <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 text-[13px] leading-relaxed text-slate-600">
        {ed(`${blockKey}.item_texts.${index}`, texts[index] || 'Tab content goes here.', 'longtext')}
      </div>
    </div>
  );
}

const countdownParts = (date) => {
  const target = new Date(date || '').getTime();
  if (!Number.isFinite(target)) return null;
  const left = target - Date.now();
  if (left <= 0) return null;
  const sec = Math.floor(left / 1000);
  return {
    days: Math.floor(sec / 86400),
    hours: Math.floor((sec % 86400) / 3600),
    minutes: Math.floor((sec % 3600) / 60),
    seconds: sec % 60,
  };
};

/** Countdown: ticks every second and disappears once the date passes. */
function CountdownBlock({ date }) {
  const [parts, setParts] = React.useState(() => countdownParts(date));
  React.useEffect(() => {
    setParts(countdownParts(date));
    const timer = setInterval(() => setParts(countdownParts(date)), 1000);
    return () => clearInterval(timer);
  }, [date]);
  if (!parts) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const cell = (value, label) => (
    <div className="min-w-[64px] rounded-xl bg-white/15 px-3 py-2 text-center">
      <div className="text-xl font-black tabular-nums text-white">{pad(value)}</div>
      <div className="text-[9px] font-bold uppercase tracking-wider text-white/70">{label}</div>
    </div>
  );
  return (
    <div className="mt-6 flex flex-wrap justify-center gap-2">
      {cell(parts.days, 'days')}
      {cell(parts.hours, 'hrs')}
      {cell(parts.minutes, 'min')}
      {cell(parts.seconds, 'sec')}
    </div>
  );
}

/**
 * Enquiry form / newsletter. Posts to the tenant's real inquiry inbox so a lead
 * lands in the dashboard; in edit mode it only shows a preview hint.
 */
function LeadFormBlock({
  block,
  blockKey,
  ed,
  editMode,
  ink,
  slug,
  brandName = '',
  controls = null,
  newsletter = false,
  buttonText = '#ffffff',
}) {
  const [form, setForm] = React.useState({ name: '', phone: '', email: '', message: '' });
  const [status, setStatus] = React.useState('idle');
  const [note, setNote] = React.useState('');
  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (editMode) {
      setStatus('preview');
      setNote('Preview only — visitors can submit this form on your live site.');
      return;
    }
    if (!slug) {
      setStatus('error');
      setNote('This form goes live once the website is published.');
      return;
    }
    if (newsletter) {
      const e = String(form.email || '').trim();
      if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(e)) {
        setStatus('error');
        setNote('Please enter a valid email address.');
        return;
      }
    } else {
      const check = validateEnquiryLead(form);
      if (!check.ok) {
        setStatus('error');
        setNote(check.error);
        return;
      }
    }
    setStatus('sending');
    try {
      const payload = newsletter
        ? { name: form.name, email: form.email, phone: '', message: 'Newsletter signup', source_page: 'newsletter' }
        : {
            name: form.name,
            phone: form.phone,
            email: form.email,
            message: form.message,
            source_page: 'section_form',
          };
      const res = await apiFetch(`/public/school/${encodeURIComponent(slug)}/inquiry`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setForm({ name: '', phone: '', email: '', message: '' });
      if (newsletter) {
        setStatus('done');
        setNote(res?.message || 'Thank you — we will be in touch.');
      } else {
        setStatus('idle');
        setNote('');
        showEnquiryReceivedToast(toast, res, brandName);
      }
    } catch (err) {
      setStatus('error');
      setNote(err?.message || 'Could not send that. Please try again.');
    }
  };

  const field =
    'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none';
  const labels = rowArr(block, 'items');
  // Button copy must read on the button itself, whatever brand colour it uses.
  const buttonFg = ensureText(buttonText, ink, 3.5);

  const resetForm = () => {
    setStatus('idle');
    setNote('');
  };

  if (status === 'done' && !newsletter) {
    return (
      <div className="mt-6">
        <EnquirySubmitSuccess
          title="Message received"
          message={note}
          note="Our team will review your request and respond shortly."
          primaryColor={ink}
          onSendAnother={resetForm}
          sendAnotherLabel="Send another message"
        />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-2.5">
      {newsletter ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            {...enquiryFieldAttrs.email}
            value={form.email}
            onChange={set('email')}
            placeholder="you@example.com"
            className={field}
          />
          <button
            type="submit"
            className="shrink-0 rounded-lg px-5 py-2.5 text-[13px] font-bold"
            style={{ backgroundColor: ink, color: buttonFg }}
          >
            {ed(`${blockKey}.cta_label`, block.cta_label || 'Subscribe')}
          </button>
        </div>
      ) : (
        <>
          <EnquirySubmitErrorBanner message={status === 'error' ? note : ''} />
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-slate-500">
                {ed(`${blockKey}.items.0`, labels[0] || 'Your name')}
              </span>
              <input {...enquiryFieldAttrs.name} value={form.name} onChange={set('name')} className={field} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-slate-500">
                {ed(`${blockKey}.items.1`, labels[1] || 'Phone number')}
              </span>
              <input {...enquiryFieldAttrs.phone} value={form.phone} onChange={set('phone')} className={field} />
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-[11px] font-bold text-slate-500">
              {ed(`${blockKey}.items.2`, labels[2] || 'Email *')}
            </span>
            <input {...enquiryFieldAttrs.email} value={form.email} onChange={set('email')} className={field} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-bold text-slate-500">
              {ed(`${blockKey}.items.3`, labels[3] || 'Message *')}
            </span>
            <textarea
              {...enquiryFieldAttrs.message}
              rows={3}
              value={form.message}
              onChange={set('message')}
              placeholder={requiredMark(inquiryPlaceholder(controls || { category: 'local', texts: {} }))}
              className={field}
            />
          </label>
          <button
            type="submit"
            disabled={status === 'sending'}
            className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-[13px] font-bold disabled:opacity-60"
            style={{ backgroundColor: ink, color: buttonFg }}
          >
            {status === 'sending' ? 'Sending…' : ed(`${blockKey}.cta_label`, block.cta_label || 'Send enquiry')}
            <Send className="h-3.5 w-3.5" />
          </button>
        </>
      )}
      {(note && status !== 'error') || editMode ? (
        <p data-edit-ui="1" className="text-[11px] font-semibold text-slate-500">
          {note || 'Preview — visitors can submit this form on your live site.'}
        </p>
      ) : null}
    </form>
  );
}

/** Social mark: brand glyph resolved from the row's stored network name. */
const SOCIAL_MARKS = {
  facebook: Facebook,
  instagram: Instagram,
  youtube: Youtube,
  linkedin: Linkedin,
  twitter: Twitter,
  whatsapp: MessageCircle,
  telegram: Send,
  other: Globe,
};

function socialFromUrl(url) {
  const value = String(url || '').toLowerCase();
  if (value.includes('facebook') || value.includes('fb.me')) return 'facebook';
  if (value.includes('instagram')) return 'instagram';
  if (value.includes('youtube') || value.includes('youtu.be')) return 'youtube';
  if (value.includes('linkedin')) return 'linkedin';
  if (value.includes('twitter') || value.includes('x.com')) return 'twitter';
  if (value.includes('whatsapp') || value.includes('wa.me')) return 'whatsapp';
  if (value.includes('telegram')) return 'telegram';
  return 'other';
}

export default function CustomBlocks({ w = {}, pal = {}, before = '', anchor = '', rows = null, path = 'theme_controls.blocks' }) {  const controls = getThemeControls(w);
  const all = Array.isArray(rows) ? rows : Array.isArray(controls.blocks) ? controls.blocks : [];
  const { ed, editMode } = useSiteInlineEdit(w);
  // Row editors are uncontrolled (no re-render per keystroke), so a structural
  // change — move up/down, delete — bumps this to remount them with fresh values.
  const [rowEpoch, setRowEpoch] = React.useState(0);
  // Each section remembers the theme section it should sit above (`before`), so
  // a client can insert a block between Hero and Programmes — not just at the end.
  const entries = all
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => String(block?.before || '') === String(anchor));
  if (!entries.length && (anchor || !editMode)) return null;

  // Brand colour used for text/icons: darkened only when the brand is too pale
  // to read on the white cards. `band` is the same brand when it must carry
  // white copy instead.
  const ink = ensureText(pal?.s600 || '#1e3a8a', '#ffffff', 3.2);
  const band = bandColor(pal?.s600 || '#1e3a8a');
  const onBand = readableOn(band);
  // Cards/bars that carry white copy are darkened just enough to stay readable.
  const deep = bandColor(pal?.s700 || pal?.s600 || '#0f172a');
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

  /* ---------- paired rows: items / item_texts / item_values / images ----------
     Widgets like FAQ, steps, pricing, team and testimonials keep four parallel
     arrays. These helpers always write them together so one row can never shift
     another row's answer, price or photo. */
  const rowText = (block, i) => String(rowArr(block, 'item_texts')[i] || '');
  const rowValue = (block, i) => String(rowArr(block, 'item_values')[i] || '');
  const rowImage = (block, i) => String(rowArr(block, 'images')[i] || '');

  /** Append one empty, index-aligned row to every paired array. */
  const appendRow = (block, index, seed = {}) => {
    const items = rowArr(block, 'items');
    const pad = (field, value = '') => {
      const out = [...rowArr(block, field)];
      while (out.length < items.length) out.push('');
      out.push(value);
      return out;
    };
    saveBlock(index, {
      items: [...items, seed.item || 'New row'],
      item_texts: pad('item_texts', seed.text || ''),
      item_values: pad('item_values', seed.value || ''),
      images: pad('images', ''),
      item_icons: pad('item_icons', ''),
    });
  };

  /** Drop a row from every paired array at once. */
  const removeRowAt = (block, index, i) => {
    const drop = (field) => rowArr(block, field).filter((_v, k) => k !== i);
    const patch = { items: drop('items') };
    ['item_texts', 'item_values', 'images', 'item_icons'].forEach((field) => {
      if (Array.isArray(block[field])) patch[field] = drop(field);
    });
    saveBlock(index, patch);
    setRowEpoch((n) => n + 1);
  };

  /** Move a paired row up/down, keeping every parallel array on the same row. */
  const moveRowAt = (block, index, i, delta) => {
    const items = rowArr(block, 'items');
    const to = i + delta;
    if (to < 0 || to >= items.length) return;
    const swap = (arr) => {
      const out = [...arr];
      while (out.length < items.length) out.push('');
      [out[i], out[to]] = [out[to], out[i]];
      return out;
    };
    const patch = { items: swap(items) };
    ['item_texts', 'item_values', 'images', 'item_icons'].forEach((field) => {
      if (Array.isArray(block[field])) patch[field] = swap(block[field]);
    });
    saveBlock(index, patch);
    setRowEpoch((n) => n + 1);
  };

  /** Edit one cell of a paired array without touching the others. */
  const setRowField = (block, index, field, i, value) => {
    const out = [...rowArr(block, field)];
    while (out.length < rowArr(block, 'items').length) out.push('');
    out[i] = value;
    saveBlock(index, { [field]: out });
  };

  const rowPhoto = (index, i) => (file) => {
    if (!file) return;
    postToParent({ action: 'image-file', key: `${path}.${index}.images.${i}`, file });
  };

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
      data-site-category={String(w.category || w.business_category || w.theme_category || 'school').toLowerCase()}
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
              <div className="px-4 py-3 text-center text-[12px] font-semibold" style={{ backgroundColor: band, color: onBand }}>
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

        /* ---------------- basic widget library ---------------- */

        if (block.kind === 'heading') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className={block.align === 'center' ? 'text-center' : ''}>
                {kicker}
                <h2 className={`${head} text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} text-slate-600 ${block.align === 'center' ? 'mx-auto' : ''}`}>{body}</p> : null}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'button') {
          const center = block.align === 'center';
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div className={`max-w-7xl mx-auto px-5 sm:px-8 py-8 ${center ? 'text-center' : ''}`}>
                <a
                  href={block.cta_href || '#contact'}
                  className="inline-flex items-center gap-2 rounded-lg px-6 py-3 text-sm font-bold shadow-sm"
                  style={{ backgroundColor: band, color: onBand }}
                >
                  {ed(`${key}.cta_label`, block.cta_label || 'Get started')} <ArrowRight className="w-4 h-4" />
                </a>
                {editMode ? (
                  <div className={`mt-3 flex max-w-sm items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 ${center ? 'mx-auto' : ''}`}>
                    <Link2 className="h-3 w-3 shrink-0 text-slate-400" />
                    <input
                      defaultValue={block.cta_href || ''}
                      placeholder="Link — /contact or https://…"
                      onBlur={(e) => saveBlock(index, { cta_href: e.target.value.trim() })}
                      className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                ) : null}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'image') {
          // A photo widget with no photo is nothing to a visitor (the uploader
          // placeholder is editor chrome, never public content).
          if (!block.image && !editMode) return null;
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <figure className="mx-auto max-w-4xl">
                <PhotoTile
                  value={block.image}
                  label="Upload a photo"
                  className="aspect-[16/9] w-full max-h-[420px] rounded-2xl border border-slate-200 bg-slate-100"
                  onFile={(file) => {
                    if (file) postToParent({ action: 'image-file', key: `${path}.${index}.image`, file });
                  }}
                  onRemove={() => saveBlock(index, { image: '' })}
                />
                <figcaption className="mt-2 text-center text-[11px] font-semibold text-slate-500">
                  {ed(`${key}.title`, block.title || 'Add a caption')}
                </figcaption>
              </figure>
            </BlockShell>
          );
        }

        if (block.kind === 'divider') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div className="max-w-7xl mx-auto px-5 sm:px-8 py-6">
                <hr className="border-t-2 border-slate-200" />
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'spacer') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div
                aria-hidden
                style={{ height: 72 }}
                className={editMode ? 'mx-5 my-2 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 text-center text-[10px] font-bold leading-[72px] text-slate-400' : ''}
              >
                {editMode ? 'Spacer — empty space' : ''}
              </div>
            </BlockShell>
          );
        }

        /* ---------------- content widget library ---------------- */

        if (block.kind === 'quote') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="mx-auto max-w-4xl">
                <div className={`grid gap-4 ${items.length > 1 ? 'sm:grid-cols-2' : ''}`}>
                  {items.map((item, i) => (
                    <figure key={i} className="relative rounded-2xl border border-slate-200 bg-white p-6">
                      <Quote className="h-5 w-5" style={{ color: ink }} />
                      <blockquote className="mt-3 text-[14px] leading-relaxed text-slate-700">
                        {ed(`${key}.items.${i}`, item || 'Paste the quote here.', 'longtext')}
                      </blockquote>
                      <figcaption className="mt-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        — {ed(`${key}.item_texts.${i}`, rowText(block, i) || 'Name')}
                      </figcaption>
                      {editMode ? <RowTrash onRemove={() => removeRowAt(block, index, i)} /> : null}
                    </figure>
                  ))}
                </div>
                {editMode ? <AddRow label="Add quote" onAdd={() => appendRow(block, index, { item: 'Paste the quote here.', text: 'Name' })} className="mt-3 w-full" /> : null}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'accordion') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="mx-auto max-w-3xl">
                <div className="text-center">
                  <h2 className={`${head} text-slate-900`}>{title}</h2>
                  {body ? <p className={`${sub} mx-auto text-slate-600`}>{body}</p> : null}
                </div>
                <AccordionBlock
                  block={block}
                  blockKey={key}
                  ed={ed}
                  editMode={editMode}
                  onRemoveRow={(i) => removeRowAt(block, index, i)}
                  onAddRow={() => appendRow(block, index, { item: 'New question', text: '' })}
                />
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'tabs') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="mx-auto max-w-3xl">
                <h2 className={`${head} text-center text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} mx-auto text-center text-slate-600`}>{body}</p> : null}
                <TabsBlock
                  block={block}
                  blockKey={key}
                  ed={ed}
                  editMode={editMode}
                  onRemoveRow={(i) => removeRowAt(block, index, i)}
                  onAddRow={() => appendRow(block, index, { item: 'New tab', text: '' })}
                />
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'steps') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <h2 className={`${head} text-slate-900`}>{title}</h2>
              {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
              <ol className="mt-7 grid gap-4 sm:grid-cols-3">
                {items.map((item, i) => (
                  <li key={i} className="relative rounded-2xl border border-slate-200 bg-white p-5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-black" style={{ backgroundColor: band, color: onBand }}>
                      {i + 1}
                    </span>
                    <h3 className="mt-3 text-[14px] font-bold text-slate-900">{ed(`${key}.items.${i}`, item || 'Step')}</h3>
                    <p className="mt-1 text-[12px] leading-relaxed text-slate-600">
                      {ed(`${key}.item_texts.${i}`, rowText(block, i) || 'Describe this step.', 'longtext')}
                    </p>
                    {editMode ? <RowTrash onRemove={() => removeRowAt(block, index, i)} /> : null}
                  </li>
                ))}
              </ol>
              {editMode ? <AddRow label="Add step" onAdd={() => appendRow(block, index, { item: 'New step', text: '' })} className="mt-3 w-full" /> : null}
            </BlockShell>
          );
        }

        if (block.kind === 'pricing') {
          const planRows = Array.isArray(block.rows) ? block.rows : [];
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="text-center">
                <h2 className={`${head} text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} mx-auto text-slate-600`}>{body}</p> : null}
              </div>
              <div className="mt-7 grid gap-4 sm:grid-cols-3">
                {items.map((item, i) => {
                  const features = Array.isArray(planRows[i]) ? planRows[i] : [];
                  return (
                    <div key={i} className="relative flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="text-[13px] font-bold uppercase tracking-wider text-slate-500">{ed(`${key}.items.${i}`, item || 'Plan')}</h3>
                      <div className="mt-2 text-2xl font-black" style={{ color: ink }}>
                        {ed(`${key}.item_values.${i}`, rowValue(block, i) || '₹ 0')}
                      </div>
                      <ul className="mt-3 flex-1 space-y-1.5">
                        {features.map((feature, f) => (
                          <li key={f} className="flex items-start gap-1.5 text-[12px] text-slate-600">
                            <Check className="mt-0.5 h-3 w-3 shrink-0" style={{ color: ink }} />
                            <span>{ed(`${key}.rows.${i}.${f}`, feature)}</span>
                          </li>
                        ))}
                      </ul>
                      <a
                        href={block.cta_href || '#contact'}
                        className="mt-4 rounded-lg px-4 py-2 text-center text-[12px] font-bold"
                        style={{ backgroundColor: band, color: onBand }}
                      >
                        {ed(`${key}.cta_label`, block.cta_label || 'Choose this plan')}
                      </a>
                      {editMode ? <RowTrash onRemove={() => removeRowAt(block, index, i)} /> : null}
                    </div>
                  );
                })}
              </div>
              {editMode ? <AddRow label="Add plan" onAdd={() => appendRow(block, index, { item: 'New plan', value: '₹ 0' })} className="mt-3 w-full" /> : null}
            </BlockShell>
          );
        }

        if (block.kind === 'testimonials') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <h2 className={`${head} text-slate-900`}>{title}</h2>
              {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
              <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item, i) => {
                  const stars = Math.max(0, Math.min(5, parseInt(rowValue(block, i), 10) || 5));
                  return (
                    <figure key={i} className="relative rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex gap-0.5">
                        {Array.from({ length: stars }).map((_s, s) => (
                          <Star key={s} className="h-3.5 w-3.5 fill-current" style={{ color: ink }} />
                        ))}
                      </div>
                      <blockquote className="mt-3 text-[12.5px] leading-relaxed text-slate-600">
                        {ed(`${key}.item_texts.${i}`, rowText(block, i) || 'Write the review here.', 'longtext')}
                      </blockquote>
                      <figcaption className="mt-4 flex items-center gap-2.5">
                        {rowImage(block, i) ? (
                          <img
                            src={resolveMediaUrl(rowImage(block, i))}
                            alt=""
                            className="h-9 w-9 shrink-0 rounded-full border border-slate-200 object-cover"
                          />
                        ) : editMode ? (
                          <PhotoTile
                            value=""
                            label="Photo"
                            className="h-9 w-9 shrink-0 rounded-full border border-slate-200 bg-slate-100"
                            onFile={rowPhoto(index, i)}
                          />
                        ) : (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-black text-slate-400">
                            {String(item || '?').trim().charAt(0).toUpperCase() || '?'}
                          </span>
                        )}
                        <span className="text-[12px] font-bold text-slate-900">{ed(`${key}.items.${i}`, item || 'Name')}</span>
                      </figcaption>
                      {editMode ? <RowTrash onRemove={() => removeRowAt(block, index, i)} /> : null}
                    </figure>
                  );
                })}
              </div>
              {editMode ? <AddRow label="Add review" onAdd={() => appendRow(block, index, { item: 'Name', text: '', value: '5' })} className="mt-3 w-full" /> : null}
            </BlockShell>
          );
        }

        if (block.kind === 'team') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <h2 className={`${head} text-slate-900`}>{title}</h2>
              {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
              <div className="mt-7 grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                {items.map((item, i) => (
                  <div key={i} className="relative rounded-2xl border border-slate-200 bg-white p-4 text-center">
                    {rowImage(block, i) ? (
                      <img
                        src={resolveMediaUrl(rowImage(block, i))}
                        alt=""
                        className="mx-auto h-20 w-20 rounded-full border border-slate-200 object-cover"
                      />
                    ) : editMode ? (
                      <PhotoTile
                        value=""
                        label="Photo"
                        className="mx-auto h-20 w-20 rounded-full border border-slate-200 bg-slate-100"
                        onFile={rowPhoto(index, i)}
                      />
                    ) : (
                      <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-slate-100 text-xl font-black text-slate-400">
                        {String(item || '?').trim().charAt(0).toUpperCase() || '?'}
                      </span>
                    )}
                    <h3 className="mt-3 text-[13px] font-bold text-slate-900">{ed(`${key}.items.${i}`, item || 'Name')}</h3>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {ed(`${key}.item_texts.${i}`, rowText(block, i) || 'Role')}
                    </p>
                    {editMode ? <RowTrash onRemove={() => removeRowAt(block, index, i)} /> : null}
                  </div>
                ))}
              </div>
              {editMode ? <AddRow label="Add person" onAdd={() => appendRow(block, index, { item: 'Name', text: 'Role' })} className="mt-3 w-full" /> : null}
            </BlockShell>
          );
        }

        if (block.kind === 'logos') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10">
                {block.title ? (
                  <p className="text-center text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">
                    {ed(`${key}.title`, block.title)}
                  </p>
                ) : null}
                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {items.map((item, i) => (
                    <div key={i} className="relative flex h-16 items-center justify-center rounded-xl border border-slate-200 bg-white px-3">
                      {rowImage(block, i) ? (
                        <img src={resolveMediaUrl(rowImage(block, i))} alt="" className="max-h-8 w-auto object-contain" />
                      ) : (
                        <span className="text-[12px] font-bold text-slate-500">{ed(`${key}.items.${i}`, item || 'Logo')}</span>
                      )}
                      {editMode ? (
                        <>
                          <button
                            type="button"
                            title="Upload a logo"
                            onClick={() => {
                              const input = document.createElement('input');
                              input.type = 'file';
                              input.accept = 'image/*';
                              input.onchange = (e) => rowPhoto(index, i)(e.target.files?.[0]);
                              input.click();
                            }}
                            className="absolute bottom-1 right-1 rounded bg-white/90 p-0.5 text-slate-400 shadow-sm hover:text-slate-700"
                          >
                            <ImagePlus className="h-3 w-3" />
                          </button>
                          <RowTrash onRemove={() => removeRowAt(block, index, i)} />
                        </>
                      ) : null}
                    </div>
                  ))}
                </div>
                {editMode ? <AddRow label="Add logo" onAdd={() => appendRow(block, index, { item: 'Logo' })} className="mt-3 w-full" /> : null}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'progress') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="mx-auto max-w-2xl">
                <h2 className={`${head} text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
                <div className="mt-6 space-y-3.5">
                  {items.map((item, i) => {
                    const percent = Math.max(0, Math.min(100, parseInt(rowValue(block, i), 10) || 0));
                    return (
                      <div key={i} className="relative">
                        <div className="mb-1 flex items-center justify-between text-[12px] font-bold text-slate-700">
                          <span>{ed(`${key}.items.${i}`, item || 'Skill')}</span>
                          <span style={{ color: ink }}>{percent}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                          <div className="h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: ink }} />
                        </div>
                        {editMode ? (
                          <div className="mt-1.5 flex items-center gap-2">
                            <input
                              type="range"
                              min="0"
                              max="100"
                              defaultValue={percent}
                              onChange={(e) => setRowField(block, index, 'item_values', i, e.target.value)}
                              className="h-1 flex-1 accent-slate-700"
                            />
                            <RowTrash onRemove={() => removeRowAt(block, index, i)} />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                {editMode ? <AddRow label="Add bar" onAdd={() => appendRow(block, index, { item: 'New skill', value: '70' })} className="mt-3 w-full" /> : null}
              </div>
            </BlockShell>
          );
        }

        /* ---------------- marketing widget library ---------------- */

        if (block.kind === 'form') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="mx-auto grid max-w-4xl gap-6 sm:grid-cols-2 sm:items-start">
                <div>
                  <h2 className={`${head} text-slate-900`}>{title}</h2>
                  {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                  <LeadFormBlock
                    block={block}
                    blockKey={key}
                    ed={ed}
                    editMode={editMode}
                    ink={ink}
                    slug={w.slug || ''}
                    brandName={w.brand_name || ''}
                    controls={getThemeControls(w)}
                  />
                </div>
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'newsletter') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10">
                <div className="rounded-3xl px-6 py-8 text-white sm:px-10" style={{ backgroundColor: deep }}>
                  <div className="mx-auto max-w-2xl text-center">
                    <h2 className={`${head}`}>{title}</h2>
                    {body ? <p className={`${sub} mx-auto text-white/80`}>{body}</p> : null}
                    <div className="mt-5 text-left">
                      <LeadFormBlock
                        block={block}
                        blockKey={key}
                        ed={ed}
                        editMode={editMode}
                        ink="#ffffff"
                        buttonText={deep}
                        slug={w.slug || ''}
                        newsletter
                      />
                    </div>
                  </div>
                </div>
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'social') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10">
                {block.title ? (
                  <p className="text-center text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">
                    {ed(`${key}.title`, block.title)}
                  </p>
                ) : null}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  {items.map((item, i) => {
                    const network = String(rowArr(block, 'item_icons')[i] || '').toLowerCase() || socialFromUrl(item);
                    const Mark = SOCIAL_MARKS[network] || Globe;
                    return (
                      <span key={i} className="relative inline-flex">
                        <a
                          href={item || '#'}
                          target="_blank"
                          rel="noreferrer"
                          title={network}
                          className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 transition hover:text-slate-900"
                        >
                          <Mark className="h-4 w-4" />
                        </a>
                        {editMode ? <RowTrash onRemove={() => removeRowAt(block, index, i)} /> : null}
                      </span>
                    );
                  })}
                </div>
                {editMode ? (
                  <div className="mx-auto mt-4 max-w-md">
                    <AddRow label="Add social link" onAdd={() => appendRow(block, index, { item: 'https://' })} className="w-full" />
                  </div>
                ) : null}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'links') {
          const labels = items.map((v) => String(v || ''));
          const urls = rowArr(block, 'item_texts');
          const notes = rowArr(block, 'item_values');
          const icons = rowArr(block, 'item_icons');
          const noteAt = (i) => String(notes[i] || '').trim();
          const iconAt = (i) => String(icons[i] || '').trim().toLowerCase();
          // Auto: a short row of short labels reads best as buttons; any written
          // description needs a second column (table); everything else is a list.
          const auto =
            labels.some((_l, i) => noteAt(i)) || labels.length >= 5
              ? 'table'
              : labels.length <= 3 && labels.every((l) => l.length <= 22)
                ? 'buttons'
                : 'list';
          const layout = ['list', 'table', 'buttons'].includes(block.layout) ? block.layout : auto;
          const pick = (next) => saveBlock(index, { layout: next });
          if (!labels.length && !editMode) return null;
          // One wrapper for every row: a real link when there is a URL, plain
          // text otherwise — so a half-filled row never becomes a dead link.
          const asLink = (href, cls, children, style) =>
            href ? (
              <a
                href={href}
                target={isExternalHref(href) ? '_blank' : undefined}
                rel={isExternalHref(href) ? 'noreferrer' : undefined}
                className={cls}
                style={style}
              >
                {children}
              </a>
            ) : (
              <span className={cls} style={style}>{children}</span>
            );
          const mark = (icon) =>
            icon ? (
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ background: `${ink}12`, color: ink }}
              >
                <IconGlyph name={icon} className="h-4 w-4" />
              </span>
            ) : null;
          const rowsUi = labels.map((label, i) => {
            const href = linkHref(urls[i]);
            const note = noteAt(i);
            const icon = iconAt(i);
            const head_ = (
              <span className="flex flex-1 min-w-0 flex-col">
                <span className="block font-bold leading-snug text-slate-900">{label || 'Untitled link'}</span>
                {note ? (
                  <span className="mt-0.5 block text-[12px] font-normal leading-snug text-slate-500">{note}</span>
                ) : null}
              </span>
            );
            return { label, i, href, note, icon, head_ };
          });
          const LAYOUTS = [
            ['auto', 'Auto', 'Picks buttons, list or table from your links'],
            ['list', 'List', 'Stacked rows with an arrow'],
            ['table', 'Table', 'Two columns: link + description'],
            ['buttons', 'Buttons', 'Inline pills — best for 2–3 short links'],
          ];
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="max-w-4xl">
                <h2 className={`${head} text-slate-900`}>{title}</h2>
                {body ? <p className={`${sub} text-slate-600`}>{body}</p> : null}

                {editMode ? (
                  <div data-edit-ui="1" className="mt-4 flex flex-wrap items-center gap-1.5">
                    <span className="text-[9px] font-bold uppercase tracking-widest text-slate-400">Layout</span>
                    {LAYOUTS.map(([id2, lbl, tip]) => (
                      <button
                        key={id2}
                        type="button"
                        title={tip}
                        onClick={() => pick(id2)}
                        className={`rounded-md border px-2 py-1 text-[10px] font-bold ${
                          String(block.layout || 'auto') === id2
                            ? 'border-[#EE6330] bg-orange-50 text-[#c2461c]'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                    <span className="ml-auto text-[9px] font-semibold text-slate-400">
                      {labels.length} link{labels.length === 1 ? '' : 's'} · auto picks the best fit
                    </span>
                  </div>
                ) : null}

                {!labels.length ? (
                  <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-center text-[13px] font-semibold text-slate-500">
                    No links yet — add the first one below.
                  </div>
                ) : layout === 'buttons' ? (
                  <div className="mt-5 flex flex-wrap gap-2.5">
                    {rowsUi.map(({ i, href, label, icon, note }) => (
                      <span key={i} className="relative inline-flex">
                        {asLink(
                          href,
                          'inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold transition hover:opacity-90',
                          <>
                            {icon ? <IconGlyph name={icon} className="h-3.5 w-3.5" /> : null}
                            <span>{label || 'Untitled link'}</span>
                            {href ? <ArrowRight className="h-3.5 w-3.5" /> : null}
                            {note ? <span className="sr-only">{note}</span> : null}
                          </>,
                          { backgroundColor: href ? `${ink}12` : `${ink}0f`, color: ink }
                        )}
                        {editMode ? <RowTrash onRemove={() => removeRowAt(block, index, i)} /> : null}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div
                    className={`mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white ${
                      layout === 'table' ? '' : 'divide-y divide-slate-100'
                    }`}
                  >
                    {layout === 'table' ? (
                      <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-slate-500">
                        <span className="flex-1">Link</span>
                        <span className="hidden flex-1 sm:block">What it is</span>
                        <span className="w-4 shrink-0" />
                      </div>
                    ) : null}
                    {rowsUi.map(({ i, href, label, note, icon, head_ }) => (
                      <div key={i} className="relative flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50">
                        {layout === 'table' ? (
                          <>
                            <span className="flex min-w-0 flex-1">
                              {asLink(
                                href,
                                'flex items-center gap-2 font-bold text-slate-900',
                                <>
                                  {icon ? (
                                    <span style={{ color: ink }}>
                                      <IconGlyph name={icon} className="h-3.5 w-3.5" />
                                    </span>
                                  ) : null}
                                  <span className="truncate">{label || 'Untitled link'}</span>
                                  {href ? <ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: ink }} /> : null}
                                </>
                              )}
                            </span>
                            <span className="hidden flex-1 text-[12px] leading-snug text-slate-500 sm:block">
                              {note || <span className="text-slate-300">—</span>}
                            </span>
                          </>
                        ) : (
                          asLink(
                            href,
                            'flex flex-1 min-w-0 items-center gap-3',
                            <>
                              {mark(icon)}
                              {head_}
                              {href ? <ArrowRight className="h-4 w-4 shrink-0" style={{ color: ink }} /> : null}
                            </>
                          )
                        )}
                        {editMode ? <RowTrash onRemove={() => removeRowAt(block, index, i)} /> : null}
                      </div>
                    ))}
                  </div>
                )}

                {editMode ? (
                  <div data-edit-ui="1" className="mt-4 rounded-2xl border border-dashed border-orange-300 bg-orange-50/40 p-2.5">
                    <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
                      <span className="text-[9px] font-black uppercase tracking-widest text-orange-700">Links</span>
                      <span className="text-[10px] font-semibold text-slate-500">
                        Label, where it goes, and an optional one-line note.
                      </span>
                    </div>
                    <div className="space-y-2">
                      {labels.map((label, i) => {
                        const href = linkHref(urls[i]);
                        const typed = String(urls[i] || '').trim();
                        return (
                          <div
                            key={`${i}-${rowEpoch}`}
                            className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
                          >
                            <div className="flex items-center gap-1.5">
                              <SiteIconPicker
                                value={iconAt(i)}
                                title="Choose this link’s icon"
                                onPick={(name) => setItemIcon(block, index, i, name)}
                              />
                              <input
                                defaultValue={label}
                                placeholder="Link label — e.g. Where’s My Refund?"
                                onBlur={(e) => setRowField(block, index, 'items', i, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') e.currentTarget.blur();
                                }}
                                className="min-w-0 flex-1 rounded-md border border-transparent px-1.5 py-1 text-[12px] font-bold text-slate-800 placeholder:font-normal placeholder:text-slate-400 hover:border-slate-200 focus:border-[#EE6330] focus:outline-none"
                              />
                              <span className="flex shrink-0 items-center">
                                <button
                                  type="button"
                                  title="Move up"
                                  disabled={i === 0}
                                  onClick={() => moveRowAt(block, index, i, -1)}
                                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30"
                                >
                                  <ChevronUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Move down"
                                  disabled={i === labels.length - 1}
                                  onClick={() => moveRowAt(block, index, i, 1)}
                                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30"
                                >
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Remove this link"
                                  onClick={() => removeRowAt(block, index, i)}
                                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </span>
                            </div>
                            <div className="mt-1 grid gap-1 sm:grid-cols-2">
                              <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                                <Link2 className="h-3 w-3 shrink-0 text-slate-400" />
                                <input
                                  defaultValue={urls[i] || ''}
                                  placeholder="https://…  or  /contact  or  irs.gov"
                                  onBlur={(e) => setRowField(block, index, 'item_texts', i, e.target.value.trim())}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') e.currentTarget.blur();
                                  }}
                                  className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 placeholder:text-slate-400 focus:outline-none"
                                />
                              </div>
                              <input
                                defaultValue={noteAt(i)}
                                placeholder="One-line description (optional)"
                                onBlur={(e) => setRowField(block, index, 'item_values', i, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') e.currentTarget.blur();
                                }}
                                className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 placeholder:text-slate-400 focus:outline-none"
                              />
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 px-1">
                              {href ? (
                                <>
                                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                                    {isExternalHref(href) ? 'Opens in a new tab' : 'Opens inside this site'}
                                  </span>
                                  {href !== typed ? (
                                    <span className="truncate text-[9px] font-semibold text-slate-400">→ {href}</span>
                                  ) : null}
                                </>
                              ) : (
                                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-700">
                                  No link yet — this row shows as plain text
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <AddRow
                      label="Add link"
                      onAdd={() => appendRow(block, index, { item: 'New link' })}
                      className="mt-2 w-full"
                    />
                    <p className="mt-1.5 px-1 text-[9px] font-semibold leading-relaxed text-slate-400">
                      Tip: type a bare domain (irs.gov) and it becomes https://irs.gov. Use /page for
                      another page of your own site. Press Enter to save a field.
                    </p>
                  </div>
                ) : null}
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'download') {
          return (
            <BlockShell key={block.id || index} {...blockProps(index)}>
              <div className="mx-auto flex max-w-2xl flex-col items-start gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: band, color: onBand }}>
                  <Download className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-bold text-slate-900">{title}</h3>
                  {body ? <p className="mt-1 text-[12px] leading-relaxed text-slate-600">{body}</p> : null}
                  {editMode ? (
                    <div className="mt-2 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                      <Link2 className="h-3 w-3 shrink-0 text-slate-400" />
                      <input
                        defaultValue={block.cta_href || ''}
                        placeholder="File link — /uploads/brochure.pdf"
                        onBlur={(e) => saveBlock(index, { cta_href: e.target.value.trim() })}
                        className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 placeholder:text-slate-400 focus:outline-none"
                      />
                    </div>
                  ) : null}
                </div>
                <a
                  href={block.cta_href || '#'}
                  className="shrink-0 rounded-lg border px-4 py-2 text-[12px] font-bold"
                  style={{ borderColor: ink, color: ink }}
                >
                  {ed(`${key}.cta_label`, block.cta_label || 'Download PDF')}
                </a>
              </div>
            </BlockShell>
          );
        }

        if (block.kind === 'countdown') {
          const live = countdownParts(block.date);
          if (!live && !editMode) return null;
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10">
                <div className="rounded-3xl px-6 py-8 text-center text-white" style={{ backgroundColor: deep }}>
                  <h2 className={head}>{title}</h2>
                  {body ? <p className={`${sub} mx-auto text-white/80`}>{body}</p> : null}
                  <CountdownBlock date={block.date} />
                  {editMode ? (
                    <div className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white/10 px-2 py-1.5">
                      <Clock className="h-3 w-3 text-white/70" />
                      <input
                        type="date"
                        defaultValue={String(block.date || '').slice(0, 10)}
                        onChange={(e) => saveBlock(index, { date: e.target.value })}
                        className="bg-transparent text-[11px] font-semibold text-white focus:outline-none"
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </BlockShell>
          );
        }

        /* ---------------- utility ---------------- */

        if (block.kind === 'map') {
          const query = String(block.title || block.body || '').trim();
          return (
            <BlockShell key={block.id || index} {...blockProps(index)} tight>
              <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8">
                <div className="relative h-[320px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                  {query ? (
                    <iframe
                      title={query}
                      src={`https://maps.google.com/maps?q=${encodeURIComponent(query)}&output=embed`}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                      className="h-full w-full border-0"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                      <MapPin className="h-5 w-5" />
                      <p className="text-[12px] font-semibold">{editMode ? 'Type an address below' : 'Map coming soon'}</p>
                    </div>
                  )}
                  {editMode ? (
                    <div className="absolute inset-x-3 top-3 flex items-center gap-2 rounded-lg bg-white/95 px-2 py-1.5 shadow">
                      <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                      <input
                        defaultValue={block.title || ''}
                        placeholder="Address or place name"
                        onBlur={(e) => saveBlock(index, { title: e.target.value.trim() })}
                        className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 placeholder:text-slate-400 focus:outline-none"
                      />
                    </div>
                  ) : null}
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
                    <AutoPhoto
                      src={block.image}
                      ratio="aspect-[4/3]"
                      className="rounded-2xl border border-slate-100"
                    />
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
        <BlockDropStrip before={anchor} at={all.length} />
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

