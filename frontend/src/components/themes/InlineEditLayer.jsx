import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Bold, Blocks, BookOpen, Building2, Check,
  ChevronDown, ChevronRight, ChevronUp, ClipboardList, Copy,
  Eye, EyeOff, FilePlus, GripVertical, HelpCircle, ImagePlus, Images, Info, Italic, Layers, Link2, ListPlus,
  Loader2, Megaphone, Menu, MousePointerClick, PaintBucket, Palette, Pencil, Phone, Plus, Quote, Redo2, RotateCcw, Search,
  SlidersHorizontal, Sparkles, Trash2, Type, Underline, Undo2, Wand2, X,
} from 'lucide-react';
import { INLINE_MSG, fieldLabel, isLongField, postToParent } from '../../lib/inlineEditor';
import { resolveMediaUrl } from '../../api/client';
import { emitEditorEvent, onEditorEvent } from '../../lib/editorBus';
import { cleanSlug } from '../../lib/sitePages';
import { PAGE_SECTIONS, suggestSections } from '../../lib/pageBlueprint';
import { escapeHtml, htmlToText, sanitizeRichHtml } from '../../lib/richText';
import { BLOCK_GROUPS, BLOCK_KINDS, groupPathFor, makeBlock } from '../../lib/themeControls';
import { describeRemoval } from '../../lib/siteRestore';
import {
  addRow,
  canAddRow,
  canRemoveRow,
  collectionLabel,
  collectionMeta,
  duplicateRow,
  moveRow,
  removeRow,
  rowPathGroup,
  shiftHiddenPaths,
} from '../../lib/siteCollections';
import {
  FONT_CATALOG, FONT_WEIGHTS, SECTION_COLOR_TOKENS, SECTION_FONT_TOKENS,
} from '../../lib/siteFonts';
import { PRESET_THEME_HEX } from '../../lib/brandTheme';

// Tone presets keep "Write with AI" one click — no prompt engineering required.
const AI_TONES = [
  { id: 'professional', label: 'Professional' },
  { id: 'warm', label: 'Warm & friendly' },
  { id: 'premium', label: 'Premium' },
  { id: 'short', label: 'Short & punchy' },
];


// WordPress / Elementor style click-to-edit overlay rendered ON the live theme
// inside the console iframe. It never saves: it only reports `{key, value}` (or
// an image file) to the parent, which persists through `/site-content`.
//
// UI in edit mode:
//  1. A floating top toolbar (hint + "Fields" toggle).
//  2. A right "Fields" panel listing EVERY editable element grouped by section —
//     click any row to jump to it and open the editor.
//  3. The inline editor popup (text / long text / image replace + reset).

// A non-technical client does not read raw field keys — the Elements tab is a
// plain-language map of the page: one card per visible section, a single
// "AI fill" action, and the canvas scrolls to that part on click.
const SECTION_META = {
  'Navbar & menu': { label: 'Navigation menu', hint: 'Links in the top bar', Icon: Menu },
  Branding: { label: 'Brand & logo', hint: 'Name, tagline and logo', Icon: Building2 },
  'Notice bar': { label: 'Announcement bar', hint: 'The headline strip under the menu', Icon: Megaphone },
  Hero: { label: 'Hero banner', hint: 'The first thing visitors see', Icon: Sparkles },
  'Buttons & CTAs': { label: 'Buttons', hint: 'Action buttons and calls to action', Icon: MousePointerClick },
  About: { label: 'About section', hint: 'Who you are, in your words', Icon: Info },
  Leadership: { label: "Leader's message", hint: 'Principal / founder quote', Icon: Quote },
  'Services / Programmes': { label: 'Programmes', hint: 'Courses, classes or services', Icon: BookOpen },
  Gallery: { label: 'Gallery', hint: 'Photos and videos', Icon: Images },
  FAQs: { label: 'FAQs', hint: 'Questions parents ask', Icon: HelpCircle },
  Forms: { label: 'Forms', hint: 'Admission and enquiry forms', Icon: ClipboardList },
  Contact: { label: 'Contact details', hint: 'Phone, email and address', Icon: Phone },
  Footer: { label: 'Footer', hint: 'Bottom bar and small print', Icon: Layers },
  'Lists & bullet points': { label: 'Bullet lists', hint: 'Tap a point on the page to edit it', Icon: ListPlus },
  'Added sections': { label: 'Your sections', hint: 'Sections you added', Icon: Blocks },
  'Logos & icons': { label: 'Logos & icons', hint: 'Partner logos and small icons', Icon: Building2 },
  Images: { label: 'Photos', hint: 'Campus and gallery images', Icon: Images },
  General: { label: 'Other text', hint: 'Small labels and notes', Icon: Type },
};

function sectionMeta(section) {
  return SECTION_META[section] || { label: section, hint: '', Icon: Type };
}

// The Add tab is for clients, not developers: three things you can genuinely
// add. Editing an existing list is NOT here — you simply click the bullet on
// the page, so a duplicate "Bullet list" tile was removed.
const ADD_TYPES = [
  { id: 'page', label: 'New page', hint: 'Linked in the menu', Icon: FilePlus },
  { id: 'section', label: 'Section', hint: 'On this page', Icon: Blocks },
];
const BLOCK_PLAIN = {
  text: ['Text', 'A heading and a paragraph'],
  split: ['Photo + text', 'A picture beside writing'],
  list: ['Bullet points', 'A short list of points'],
  cards: ['Cards row', 'Two or three boxes'],
  carousel: ['Carousel', 'Swipeable cards in a row'],
  icons: ['Icon row', 'Icons with short labels'],
  slider: ['Image slider', 'Big swipeable photos'],
  gallery: ['Photo grid', 'A block of photos'],
  video: ['Video', 'A YouTube or Vimeo clip'],
  cta: ['Action banner', 'A headline with a button'],
  stats: ['Numbers row', 'Four numbers in a row'],
  banner: ['Notice strip', 'A slim highlighted line'],
  table: ['Table', 'Rows and columns of details'],
  links: ['Link list', 'Table or list of useful links'],
  heading: ['Heading', 'One big line of text'],
  button: ['Button', 'A single link button'],
  image: ['Image', 'One photo with a caption'],
  divider: ['Divider', 'A thin separating line'],
  spacer: ['Spacer', 'Empty space between sections'],
  quote: ['Quote', 'A testimonial with a name'],
  accordion: ['FAQ list', 'Questions that expand'],
  tabs: ['Tabs', 'Panels behind tab labels'],
  steps: ['Steps', 'A numbered how-it-works'],
  pricing: ['Price cards', 'Plans side by side'],
  testimonials: ['Testimonials', 'Reviews with star ratings'],
  team: ['Team', 'People with photos'],
  logos: ['Logo strip', 'Partner or client logos'],
  progress: ['Progress bars', 'Skills or results'],
  form: ['Enquiry form', 'Name, phone and message'],
  newsletter: ['Newsletter', 'An email signup bar'],
  social: ['Social links', 'Facebook, Instagram and more'],
  download: ['Download card', 'A brochure or file'],
  countdown: ['Countdown', 'Ticks down to a date'],
  map: ['Map', 'Your address on a map'],
};
const blockPlain = (kind) => BLOCK_PLAIN[kind] || ['Section', 'A block on this page'];

/** Tiny grey wireframe so a client recognises the layout before adding it. */
function SectionWireframe({ kind }) {
  const bar = (w, key, cls = 'bg-slate-300') => (
    <span key={key} className={`block h-[3px] rounded-full ${cls}`} style={{ width: w }} />
  );
  const box = (key, cls = 'bg-slate-200') => (
    <span key={key} className={`block h-5 flex-1 rounded ${cls}`} />
  );
  if (kind === 'table') {
    return (
      <span className="flex h-8 flex-col justify-center gap-[3px]">
        <span className="flex gap-[3px]">
          {['a', 'b', 'c'].map((k) => (
            <span key={k} className="block h-2 flex-1 rounded-sm bg-slate-400" />
          ))}
        </span>
        {['1', '2', '3'].map((row) => (
          <span key={row} className="flex gap-[3px]">
            {['a', 'b', 'c'].map((k) => (
              <span key={k} className="block h-[3px] flex-1 rounded-full bg-slate-200" />
            ))}
          </span>
        ))}
      </span>
    );
  }
  if (kind === 'split') {
    return (
      <span className="flex h-8 items-center gap-1.5">
        {box('img', 'bg-slate-300')}
        <span className="flex flex-1 flex-col gap-1">{[bar('90%', 'a'), bar('75%', 'b'), bar('60%', 'c')]}</span>
      </span>
    );
  }
  if (kind === 'links') {
    return (
      <span className="flex h-8 flex-col justify-center gap-[5px]">
        {['a', 'b', 'c'].map((k) => (
          <span key={k} className="flex items-center gap-1">
            {bar(k === 'a' ? '62%' : k === 'b' ? '48%' : '55%', k)}
            <span className="ml-auto block h-[5px] w-3 rounded-[1px] bg-slate-400" />
          </span>
        ))}
      </span>
    );
  }
  if (kind === 'list') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1.5">
        {['a', 'b', 'c'].map((k) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="h-[5px] w-[5px] shrink-0 rounded-full bg-slate-400" />
            {bar(k === 'a' ? '85%' : k === 'b' ? '70%' : '78%', k)}
          </span>
        ))}
      </span>
    );
  }
  if (kind === 'cards') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1.5">
        <span className="flex gap-1">{box('1'), box('2'), box('3')}</span>
        <span className="flex gap-1">{box('4', 'bg-slate-100'), box('5', 'bg-slate-100'), box('6', 'bg-slate-100')}</span>
      </span>
    );
  }
  if (kind === 'carousel') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1">
        <span className="flex items-center gap-1">
          {box('1')}
          {box('2')}
          <span className="h-3 w-3 shrink-0 rounded-full border border-slate-300" />
        </span>
        <span className="flex justify-center gap-1">
          <span className="h-[3px] w-3 rounded-full bg-slate-400" />
          <span className="h-[3px] w-1.5 rounded-full bg-slate-200" />
        </span>
      </span>
    );
  }
  if (kind === 'icons') {
    return (
      <span className="flex h-8 items-center gap-1">
        {['a', 'b', 'c', 'd'].map((k) => (
          <span key={k} className="flex flex-1 flex-col items-center gap-0.5">
            <span className="h-3 w-3 rounded-full bg-slate-300" />
            <span className="block h-[3px] w-full rounded-full bg-slate-200" />
          </span>
        ))}
      </span>
    );
  }
  if (kind === 'slider') {
    return (
      <span className="flex h-8 items-center gap-1">
        <span className="h-8 w-2 rounded bg-slate-200" />
        <span className="relative h-8 flex-1 rounded bg-slate-300">
          <span className="absolute inset-x-1 bottom-1 flex justify-center gap-0.5">
            {['a', 'b', 'c'].map((k) => (
              <span key={k} className="h-[3px] w-1.5 rounded-full bg-white/80" />
            ))}
          </span>
        </span>
        <span className="h-8 w-2 rounded bg-slate-200" />
      </span>
    );
  }
  if (kind === 'gallery') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1">
        <span className="flex gap-1">{box('1'), box('2'), box('3')}</span>
        <span className="flex gap-1">{box('4', 'bg-slate-100'), box('5', 'bg-slate-100'), box('6', 'bg-slate-100')}</span>
      </span>
    );
  }
  if (kind === 'video') {
    return (
      <span className="flex h-8 items-center justify-center">
        <span className="flex h-7 w-full items-center justify-center rounded bg-slate-200">
          <span className="h-0 w-0 border-y-[5px] border-l-[8px] border-y-transparent border-l-slate-500" />
        </span>
      </span>
    );
  }
  if (kind === 'cta') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1.5">
        {bar('80%', 'a')}
        {bar('55%', 'b', 'bg-slate-200')}
        <span className="mt-0.5 block h-2.5 w-10 rounded-full bg-slate-300" />
      </span>
    );
  }
  if (kind === 'stats') {
    return (
      <span className="flex h-8 items-center">
        <span className="flex w-full gap-1">{[box('1'), box('2'), box('3'), box('4')]}</span>
      </span>
    );
  }
  if (kind === 'banner') {
    return (
      <span className="flex h-8 items-center">
        <span className="block h-2.5 w-full rounded-full bg-slate-300" />
      </span>
    );
  }
  /* ---- wireframes for the newer widget library ---- */
  if (kind === 'heading') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1.5">
        {bar('90%', 'a', 'bg-slate-400')}
        {bar('60%', 'b', 'bg-slate-400')}
      </span>
    );
  }
  if (kind === 'button') {
    return (
      <span className="flex h-8 items-center">
        <span className="h-4 w-16 rounded-full bg-slate-400" />
        <span className="ml-1 h-4 w-4 rounded-full bg-slate-200" />
      </span>
    );
  }
  if (kind === 'image') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1">
        <span className="block h-5 w-full rounded bg-slate-300" />
        {bar('50%', 'a', 'bg-slate-200')}
      </span>
    );
  }
  if (kind === 'divider') {
    return (
      <span className="flex h-8 flex-col justify-center">
        <span className="h-[2px] w-full rounded-full bg-slate-300" />
      </span>
    );
  }
  if (kind === 'spacer') {
    return (
      <span className="flex h-8 items-center">
        <span className="h-6 w-full rounded border border-dashed border-slate-300" />
      </span>
    );
  }
  if (kind === 'quote') {
    return (
      <span className="flex h-8 items-center gap-1.5">
        <span className="text-[16px] font-black leading-none text-slate-300">“</span>
        <span className="flex flex-1 flex-col gap-1">{[bar('95%', 'a'), bar('70%', 'b', 'bg-slate-200')]}</span>
      </span>
    );
  }
  if (kind === 'accordion') {
    return (
      <span className="flex h-8 flex-col justify-center gap-[3px]">
        {['a', 'b', 'c', 'd'].map((k, i) => (
          <span key={k} className="flex items-center gap-1">
            <span className="block h-[2px] flex-1 rounded-full bg-slate-300" />
            {i === 0 ? <span className="text-[7px] font-black text-slate-400">▾</span> : null}
          </span>
        ))}
      </span>
    );
  }
  if (kind === 'tabs') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1">
        <span className="flex gap-1">
          <span className="h-2.5 w-6 rounded-sm bg-slate-400" />
          <span className="h-2.5 w-6 rounded-sm bg-slate-200" />
          <span className="h-2.5 w-6 rounded-sm bg-slate-200" />
        </span>
        <span className="block h-4 w-full rounded bg-slate-100" />
      </span>
    );
  }
  if (kind === 'steps') {
    return (
      <span className="flex h-8 items-center justify-between gap-1">
        {['1', '2', '3'].map((k, i) => (
          <span key={k} className="flex flex-1 items-center gap-1">
            <span className={`h-3 w-3 shrink-0 rounded-full ${i === 0 ? 'bg-slate-400' : 'bg-slate-300'}`} />
            {i < 2 ? <span className="block h-[2px] flex-1 rounded-full bg-slate-200" /> : null}
          </span>
        ))}
      </span>
    );
  }
  if (kind === 'pricing' || kind === 'testimonials' || kind === 'team') {
    return (
      <span className="flex h-8 items-center gap-1">
        {['1', '2', '3'].map((k) => (
          <span key={k} className="flex flex-1 flex-col items-center gap-1 rounded border border-slate-200 p-1">
            {kind === 'team' ? (
              <span className="h-3 w-3 rounded-full bg-slate-300" />
            ) : (
              <span className="block h-[3px] w-5 rounded-full bg-slate-400" />
            )}
            <span className="block h-[2px] w-full rounded-full bg-slate-200" />
          </span>
        ))}
      </span>
    );
  }
  if (kind === 'logos') {
    return (
      <span className="flex h-8 items-center gap-1">
        {['1', '2', '3', '4'].map((k) => (
          <span key={k} className="block h-3.5 flex-1 rounded bg-slate-200" />
        ))}
      </span>
    );
  }
  if (kind === 'progress') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1">
        {['90%', '70%', '50%'].map((w, i) => (
          <span key={w} className="flex items-center gap-1">
            <span className="block h-[2px] w-3 rounded-full bg-slate-300" />
            <span className="block h-[3px] rounded-full bg-slate-400" style={{ width: w }} />
            {i === 2 ? <span className="block h-[2px] flex-1 rounded-full bg-slate-100" /> : null}
          </span>
        ))}
      </span>
    );
  }
  if (kind === 'form') {
    return (
      <span className="flex h-8 flex-col justify-center gap-1">
        <span className="block h-2 w-full rounded-sm bg-slate-200" />
        <span className="block h-2 w-full rounded-sm bg-slate-200" />
        <span className="block h-3 w-10 rounded-sm bg-slate-400" />
      </span>
    );
  }
  if (kind === 'newsletter') {
    return (
      <span className="flex h-8 items-center gap-1">
        <span className="block h-3.5 flex-1 rounded-sm bg-slate-200" />
        <span className="block h-3.5 w-8 rounded-sm bg-slate-400" />
      </span>
    );
  }
  if (kind === 'social') {
    return (
      <span className="flex h-8 items-center gap-1.5">
        {['1', '2', '3', '4'].map((k) => (
          <span key={k} className="h-3.5 w-3.5 rounded-full bg-slate-300" />
        ))}
      </span>
    );
  }
  if (kind === 'download') {
    return (
      <span className="flex h-8 items-center gap-1.5 rounded border border-slate-200 p-1">
        <span className="h-4 w-4 shrink-0 rounded bg-slate-400" />
        <span className="flex flex-1 flex-col gap-1">{[bar('80%', 'a'), bar('55%', 'b', 'bg-slate-200')]}</span>
      </span>
    );
  }
  if (kind === 'countdown') {
    return (
      <span className="flex h-8 items-center justify-center gap-1">
        {['1', '2', '3', '4'].map((k) => (
          <span key={k} className="block h-4 w-3.5 rounded bg-slate-300" />
        ))}
      </span>
    );
  }
  if (kind === 'map') {
    return (
      <span className="relative flex h-8 items-center justify-center overflow-hidden rounded bg-slate-200">
        <span className="absolute inset-x-0 top-2 h-[1px] bg-slate-300" />
        <span className="absolute inset-x-0 bottom-2 h-[1px] bg-slate-300" />
        <span className="relative h-2.5 w-2.5 rounded-full border-2 border-slate-500 bg-white" />
      </span>
    );
  }
  return (
    <span className="flex h-8 flex-col justify-center gap-1.5">
      {bar('95%', 't', 'bg-slate-400')}
      {bar('80%', 'a')}
      {bar('65%', 'b')}
    </span>
  );
}

const SECTION_ORDER = [
  'Navbar & menu',
  'Notice bar',
  'Branding',
  'Hero',
  'Buttons & CTAs',
  'About',
  'Leadership',
  'Services / Programmes',
  'Gallery',
  'FAQs',
  'Forms',
  'Contact',
  'Footer',
  'Lists & bullet points',
  'Added sections',
  'Logos & icons',
  'Images',
  'General',
];

function sectionOf(rawKey) {
  const k = String(rawKey || '').replace(/^theme_controls\.(texts|labels)\./, '');
  if (/^theme_controls\.lists\./.test(rawKey)) return 'Lists & bullet points';
  if (/^theme_controls\.blocks\./.test(rawKey)) return 'Added sections';
  if (/^theme_controls\.nav/.test(rawKey)) return 'Navbar & menu';
  if (/^nav_/.test(k)) return 'Navbar & menu';
  if (/^notice_bar/.test(k)) return 'Notice bar';
  if (/^footer_/.test(k)) return 'Footer';
  if (/^(btn_|topbar_cta)/.test(k)) return 'Buttons & CTAs';
  if (/^(form_|adm_|enquiry)/.test(k)) return 'Forms';
  if (/brand_name|logo|tagline|badge_label/.test(k)) return 'Branding';
  if (/^hero/.test(k)) return 'Hero';
  if (/about/.test(k)) return 'About';
  if (/leader|principal/.test(k)) return 'Leadership';
  if (k.startsWith('programs')) return 'Services / Programmes';
  if (k.startsWith('gallery') || k.startsWith('photos') || k.startsWith('videos')) return 'Gallery';
  if (k.startsWith('faqs')) return 'FAQs';
  if (/phone|email|whatsapp|address|city|school_hours|maps|contact/.test(k)) return 'Contact';
  if (k.startsWith('theme_images')) return /^theme_images\.(icon_|logo_)/.test(k) ? 'Logos & icons' : 'Images';
  return 'General';
}

function collectFields() {
  const seen = new Map();
  // `order` is the element's position in the document, so the Elements tab lists
  // sections exactly as they appear on the page — top to bottom.
  document.querySelectorAll('[data-edit-key]').forEach((el, index) => {
    const key = el.getAttribute('data-edit-key');
    if (!key || seen.has(key)) return;
    seen.set(key, {
      key,
      kind: el.getAttribute('data-edit-kind') || 'text',
      label: fieldLabel(key),
      order: index,
    });
  });
  return [...seen.values()];
}

/** Repeatable lists a theme declared with `data-edit-list` (bullets, ticks…). */
function collectLists() {
  const out = [];
  document.querySelectorAll('[data-edit-list]').forEach((el) => {
    const key = el.getAttribute('data-edit-list');
    if (!key) return;
    let items = [];
    try {
      items = JSON.parse(el.getAttribute('data-edit-list-items') || '[]');
    } catch {
      items = [];
    }
    const rect = el.getBoundingClientRect();
    out.push({
      key,
      label: el.getAttribute('data-edit-list-label') || fieldLabel(key),
      items: Array.isArray(items) ? items.map((v) => String(v)) : [],
      rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right },
    });
  });
  return out;
}

/** Client photo gallery (`photos` array): add / remove / reorder real rows. */
function collectPhotoLists() {
  const out = [];
  document.querySelectorAll('[data-edit-photos]').forEach((el) => {
    let items = [];
    try {
      items = JSON.parse(el.getAttribute('data-edit-photos-items') || '[]');
    } catch {
      items = [];
    }
    out.push({
      path: el.getAttribute('data-edit-photos') || 'photos',
      label: el.getAttribute('data-edit-photos-label') || 'Gallery photos',
      cap: Math.max(1, Number(el.getAttribute('data-edit-photos-cap')) || 50),
      items: (Array.isArray(items) ? items : []).map((row) => ({
        url: String(row?.url || ''),
        caption: String(row?.caption || ''),
      })),
    });
  });
  return out;
}

/**
 * Repeatable groups the page declared with `data-edit-collection` (cards, stats,
 * highlights, FAQs, reviews). Same publish mechanism as lists, so the panel can
 * add / remove / reorder a group without knowing which theme rendered it.
 */
function collectCollections() {
  const seen = new Set();
  const out = [];
  document.querySelectorAll('[data-edit-collection]').forEach((el) => {
    const group = String(el.getAttribute('data-edit-collection') || '');
    const path = String(el.getAttribute('data-edit-collection-path') || '');
    if (!group || !path) return;
    const id = `${group}|${path}`;
    if (seen.has(id)) return;
    seen.add(id);
    let items = [];
    try {
      items = JSON.parse(el.getAttribute('data-edit-collection-items') || '[]');
    } catch {
      items = [];
    }
    let hidden = [];
    try {
      hidden = JSON.parse(el.getAttribute('data-edit-collection-hidden') || '[]');
    } catch {
      hidden = [];
    }
    out.push({
      group,
      path,
      label: el.getAttribute('data-edit-collection-label') || fieldLabel(group),
      kind: el.getAttribute('data-edit-collection-kind') || 'rows',
      items: Array.isArray(items) ? items : [],
      hidden: Array.isArray(hidden) ? hidden : [],
    });
  });
  return out;
}

/** Theme gallery grid tiles (stock photos included) so any of them can be deleted. */
function collectTiles() {  const el = document.querySelector('[data-edit-tiles]');
  if (!el) return { path: 'theme_controls.hidden_tiles', tiles: [], hidden: [], photoCap: 50 };
  let tiles = [];
  let hidden = [];
  try {
    tiles = JSON.parse(el.getAttribute('data-edit-tiles') || '[]');
  } catch {
    tiles = [];
  }
  try {
    hidden = JSON.parse(el.getAttribute('data-edit-tiles-hidden') || '[]');
  } catch {
    hidden = [];
  }
  return {
    path: el.getAttribute('data-edit-tiles-path') || 'theme_controls.hidden_tiles',
    photoCap: Math.max(1, Number(el.getAttribute('data-edit-photos-cap')) || 50),
    tiles: (Array.isArray(tiles) ? tiles : []).map((row) => ({
      i: Number(row?.i) || 0,
      src: String(row?.src || ''),
      alt: String(row?.alt || ''),
    })),
    hidden: (Array.isArray(hidden) ? hidden : []).map(Number),
  };
}

/** Navbar / footer menu the client can extend with custom links. */
function collectNavMenus() {
  const out = [];
  document.querySelectorAll('[data-edit-nav]').forEach((el) => {
    let rows = [];
    try {
      rows = JSON.parse(el.getAttribute('data-edit-nav-items') || '[]');
    } catch {
      rows = [];
    }
    const rect = el.getBoundingClientRect();
    out.push({
      spot: el.getAttribute('data-edit-nav') || 'menu',
      rows: Array.isArray(rows) ? rows : [],
      rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right },
    });
  });
  return out;
}

/** The DOM node that owns the current page's custom sections (and its path). */
function blocksHolder() {
  // On a custom page TWO holders exist (page sections + the site's own sections).
  // Always target the page one so "Add section" never pollutes the whole site.
  const holders = [...document.querySelectorAll('[data-edit-blocks]')];
  const holder =
    holders.find((h) => String(h.getAttribute('data-edit-blocks-path') || '').includes('.pages.')) || holders[0];
  return holder || null;
}

/** Current custom sections + the site's business category (both live in the DOM). */
function readBlocks() {
  const holder = blocksHolder();
  if (!holder) return { rows: [], path: 'theme_controls.blocks' };
  let rows = [];
  try {
    rows = JSON.parse(holder.getAttribute('data-edit-blocks') || '[]');
  } catch {
    rows = [];
  }
  // A custom page owns its own sections → `theme_controls.pages.<i>.blocks`.
  const path = holder.getAttribute('data-edit-blocks-path') || 'theme_controls.blocks';
  return { rows: Array.isArray(rows) ? rows : [], path };
}

function readCategory() {
  const holder = document.querySelector('[data-site-category]');
  return (holder && holder.getAttribute('data-site-category')) || 'school';
}

/** The site's current brand colour + font choice, mirrored onto the page root. */
function readSiteStyle() {
  const holder = document.querySelector('[data-site-brand-color]');
  let font = { family: '', scope: 'all', weight: 'regular' };
  let sectionStyle = {};
  let sections = {};
  try {
    const raw = holder?.getAttribute('data-site-font') || '';
    if (raw) font = { ...font, ...JSON.parse(raw) };
  } catch {}
  try {
    const raw = holder?.getAttribute('data-site-section-style') || '';
    if (raw) sectionStyle = JSON.parse(raw) || {};
  } catch {}
  try {
    const raw = holder?.getAttribute('data-site-sections') || '';
    if (raw) sections = JSON.parse(raw) || {};
  } catch {}
  return { brandColor: holder?.getAttribute('data-site-brand-color') || '', font, sectionStyle, sections };
}

/**
 * Colour picker that saves ONCE per drag.
 *
 * A native `<input type="color">` fires `input` on every pixel while the client
 * drags in the OS palette. Each event used to travel straight to the server, so
 * one drag produced dozens of PUTs and a stack of "Saved — live on the site"
 * toasts. This keeps a local draft, commits on idle (or the moment the palette
 * closes) and never re-sends a value the server already has.
 */
function ColorInput({ value = '#ffffff', onCommit, className = '', title = '', delay = 450 }) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const committedRef = useRef(value);
  const timerRef = useRef(0);

  // Re-seed when something else changes the colour (reset, reload, another tab),
  // but never while a drag is still settling.
  useEffect(() => {
    if (timerRef.current) return;
    setDraft(value);
    draftRef.current = value;
    committedRef.current = value;
  }, [value]);

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
    },
    []
  );

  const commit = (hex) => {
    window.clearTimeout(timerRef.current);
    timerRef.current = 0;
    const next = String(hex || '');
    if (next === committedRef.current) return;
    committedRef.current = next;
    onCommit?.(next);
  };

  return (
    <input
      type="color"
      value={draft || '#ffffff'}
      title={title}
      className={className}
      onChange={(e) => {
        const hex = e.target.value;
        setDraft(hex);
        draftRef.current = hex;
        window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => commit(hex), delay);
      }}
      // Closing the palette lands as blur — flush immediately, no waiting.
      onBlur={() => commit(draftRef.current)}
    />
  );
}

function ListItemAdder({ onAdd, placeholder = 'New item' }) {
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
    onAdd(text);
    setText('');
  };
  return (
    <div className="mt-1 flex items-center gap-1">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
        }}
        placeholder={placeholder}
        className="flex-1 min-w-0 px-1.5 py-0.5 text-[10px] border border-dashed border-slate-300 rounded focus:outline-none focus:border-[#EE6330]"
      />
      <button
        type="button"
        onClick={submit}
        disabled={!text.trim()}
        className="shrink-0 inline-flex items-center gap-0.5 rounded bg-[#EE6330] px-1.5 py-0.5 text-[9px] font-bold text-white disabled:opacity-40"
      >
        <Plus className="w-2.5 h-2.5" /> Add
      </button>
    </div>
  );
}

export default function InlineEditLayer({ enabled }) {
  // Opened as its own page (Website Themes → View → Edit): the page renders one
  // combined pill, so the in-page toolbar is suppressed to avoid two buttons.
  const standalone = typeof window !== 'undefined' && window.self === window.top;
  // Hosted console (Admin → Clients → View → Edit) renders the same combined
  // pill outside the frame, so this one hides itself and obeys its commands.
  const hostChrome = (() => {
    try {
      return window.self !== window.top && new URLSearchParams(window.location.search).get('chrome') === 'host';
    } catch {
      return false;
    }
  })();
  const ownChrome = standalone || hostChrome;
  const [target, setTarget] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  const [panel, setPanel] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('panel') === '1';
    } catch {
      return false;
    }
  });
  // Which page of this site the panel is editing, and which pages exist. Both
  // come from the site itself (`data-site-page` / `data-site-pages`), so the
  // panel always mirrors the theme's real navbar instead of a fixed list.
  const [sitePage, setSitePage] = useState('home');
  const [sitePages, setSitePages] = useState([]);
  // Removal ledger, published by the site (`data-site-removed`). Every deleted
  // text, photo, section, page or menu link is listed here with a Restore, so a
  // refresh no longer makes a removal permanent.
  const [removedItems, setRemovedItems] = useState([]);
  const [removedOpen, setRemovedOpen] = useState(false);
  const [removedFilter, setRemovedFilter] = useState('page');
  // Keep the open/closed panel in the frame URL, so a reload (or the console
  // re-mounting the iframe) does not throw the client back to a closed panel.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (panel) url.searchParams.set('panel', '1');
      else url.searchParams.delete('panel');
      window.history.replaceState(null, '', url.toString());
    } catch {
      /* no history in this context */
    }
  }, [panel]);
  const [tab, setTab] = useState('fields');
  // Manual Save: auto-save still runs, this just cross-checks what the server stored.
  const [saveState, setSaveState] = useState('idle');
  const saveTimerRef = useRef(null);
  const saveBusyRef = useRef(false);
  // `dirty` = a change was made and has not been verified with Save yet.
  const [dirty, setDirty] = useState(false);
  // WordPress-style undo / redo depth, published by the host page.
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  // Paint-bucket fill (PowerPoint style) opened from the text toolbar.
  const [fillOpen, setFillOpen] = useState(false);
  const [fillIndex, setFillIndex] = useState(0);
  const [fillAnchor, setFillAnchor] = useState({ left: 0, width: 212 });
  // Rich-text overrides for the field currently being edited (bold, size…).
  const [fieldStyleEdit, setFieldStyleEdit] = useState(null);
  const closeOnSaveRef = useRef(false);
  const markEdit = () => {
    setDirty(true);
    setSaveState('idle');
  };
  // Elements tab: collapsed section cards + a plain search over the page.
  const [query, setQuery] = useState('');
  const [openSection, setOpenSection] = useState('');
  // Expanded repeatable group in the "Cards & rows" panel (`group|path`).
  const [openCollection, setOpenCollection] = useState('');
  // Site-wide typography + brand colour (theme-level design controls).
  const [siteStyle, setSiteStyle] = useState(() => readSiteStyle());
  const [fields, setFields] = useState([]);
  // Repeatable groups found on the page (cards, stats, highlights, FAQs, reviews).
  const [collections, setCollections] = useState([]);
  const [lists, setLists] = useState([]);
  const [navMenus, setNavMenus] = useState([]);
  const [added, setAdded] = useState([]);
  // Client photo gallery + theme gallery tiles (WordPress-style add / remove).
  const [photoLists, setPhotoLists] = useState([]);
  const [galleryTiles, setGalleryTiles] = useState({ path: 'theme_controls.hidden_tiles', tiles: [], hidden: [], photoCap: 50 });
  const [photoBusy, setPhotoBusy] = useState(false);
  const [pages, setPages] = useState([]);
  const [newPage, setNewPage] = useState({ label: '', brief: '', step: 1, sections: null });
  const [pageAiBusy, setPageAiBusy] = useState(false);
  // One drag state for every sortable list (pages, sections, list items).
  const [drag, setDrag] = useState(null);
  // Palette element being dragged from the Add panel, and where it would land.
  // The payload is kept in a ref because some iframes answer `getData` late.
  const dragKindRef = useRef('');
  const droppedRef = useRef(false);
  const dragMovedRef = useRef(false);
  const [dropLine, setDropLine] = useState(null);
  // Index the navbar row being dragged — dataTransfer is unreliable in iframes.
  const navDragRef = useRef(null);
  const [newLink, setNewLink] = useState({ label: '', href: '' });
  // "Add a menu link" lives inside Elements → Navbar menu (one place for the menu).
  const [navAddOpen, setNavAddOpen] = useState(false);
  // Add tab: only one add-flow is open at a time (WordPress-style inserter).
  const [addOpen, setAddOpen] = useState('');
  // Where the next added section goes ('' = end of the page).
  const [addBefore, setAddBefore] = useState('');
  // Real insert points found on the page, so the client picks a section by name.
  const [placements, setPlacements] = useState([]);
  // Which added section has its optional font/colour row open.
  const [styleOpen, setStyleOpen] = useState(null);
  // Widget library filters (Add → Section): category chip + search text.
  const [blockGroup, setBlockGroup] = useState('all');
  const [blockQuery, setBlockQuery] = useState('');
  // The widget library filtered by chip + search: label, hint and kind all match,
  // so "faq" finds the accordion and "map" finds the map.
  const visibleBlocks = BLOCK_KINDS.filter((b) => {
    if (blockGroup !== 'all' && b.group !== blockGroup) return false;
    const q = blockQuery.trim().toLowerCase();
    if (!q) return true;
    const [label, hint] = blockPlain(b.kind);
    return `${label} ${hint} ${b.kind}`.toLowerCase().includes(q);
  });
  const boxRef = useRef(null);
  const fillBtnRef = useRef(null);
  // ---- AI state (Write with AI per field + Fill with AI per section) ----
  const [aiBusy, setAiBusy] = useState('');
  const [aiTone, setAiTone] = useState('professional');
  const [aiNote, setAiNote] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const pendingRef = useRef(null);
  const aiSeq = useRef(0);
  const aiTimerRef = useRef(null);
  // Never let a lost reply leave the AI buttons spinning forever.
  const armAiTimeout = (id) => {
    clearTimeout(aiTimerRef.current);
    aiTimerRef.current = setTimeout(() => {
      if (pendingRef.current && pendingRef.current.id === id) {
        pendingRef.current = null;
        setAiBusy('');
        setHint('AI took too long. Please try again.');
      }
    }, 40000);
  };
  const clearAiTimer = () => clearTimeout(aiTimerRef.current);

  const refresh = () => {
    setFields((prev) => {
      const next = collectFields();
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    setLists((prev) => {
      const next = collectLists();
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    setNavMenus((prev) => {
      const next = collectNavMenus();
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    setAdded((prev) => {
      const next = readBlocks().rows;
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    setPhotoLists((prev) => {
      const next = collectPhotoLists();
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    setGalleryTiles((prev) => {
      const next = collectTiles();
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    setCollections((prev) => {
      const next = collectCollections();
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    setSiteStyle((prev) => {
      const next = readSiteStyle();
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    // Page list + active page (published by the site in edit mode).
    const pageRows = (() => {
      try {
        const raw = document.body?.dataset?.sitePages;
        const rows = raw ? JSON.parse(raw) : [];
        return Array.isArray(rows) ? rows.filter((r) => r && r.id) : [];
      } catch {
        return [];
      }
    })();
    setSitePages((prev) => (JSON.stringify(prev) === JSON.stringify(pageRows) ? prev : pageRows));
    // Removal ledger (same publish mechanism, so no second fetch is needed).
    const ledger = (() => {
      try {
        const raw = document.body?.dataset?.siteRemoved;
        const rows = raw ? JSON.parse(raw) : [];
        return Array.isArray(rows) ? rows.filter((r) => r && r.kind) : [];
      } catch {
        return [];
      }
    })();
    setRemovedItems((prev) => (JSON.stringify(prev) === JSON.stringify(ledger) ? prev : ledger));
    const current = String(document.body?.dataset?.sitePage || 'home');
    setSitePage((prev) => (prev === current ? prev : current));
    setPlacements((prev) => {
      const next = [...document.querySelectorAll('[data-insert-slot]')].map((el) => ({
        id: String(el.getAttribute('data-insert-slot') || ''),
        label: String(el.getAttribute('data-insert-label') || ''),
      }));
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  };
  const placementLabel = (id) => {
    if (!id) return 'end of page';
    const row = placements.find((p) => p.id === id);
    return (row && row.label) || String(id);
  };

  useEffect(() => {
    if (!enabled) return undefined;
    postToParent({ action: 'ready' });
    postToParent({ action: 'pages-get' });
    refresh();

    // Section "Add" placeholders inside the page ask us to open the picker.
    const offBus = onEditorEvent((name, detail) => {
      if (name === 'add-block') {
        setTab('add');
        setPanel(true);
        const kind = String(detail?.kind || '');
        // Dragging a palette tile onto the page adds it right there.
        if (kind) {
          const at = Number.isInteger(detail?.at) ? Number(detail.at) : undefined;
          addBlock(kind, String(detail?.before || ''), at);
          refresh();
          return;
        }
        setAddOpen('section');
        setAddBefore(String(detail?.before || ''));
        refresh();
      }
      if (name === 'toggle-panel') {
        setPanel((v) => !v);
        refresh();
      }
    });
    const onReposition = () => refresh();
    // The site routed to another page inside this iframe — re-scan the elements
    // and move the page chips to the new page (no reload, nothing lost).
    const onSitePage = () => refresh();
    window.addEventListener('site:page-changed', onSitePage);
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);
    const onClick = (event) => {
      if (event.target?.closest?.('[data-edit-panel],[data-edit-ui]')) return;
      const el = event.target?.closest?.('[data-edit-key]');
      if (!el) return;
      event.preventDefault();
      event.stopPropagation();
      const key = el.getAttribute('data-edit-key');
      const kind = el.getAttribute('data-edit-kind') || 'text';
      const rect = el.getBoundingClientRect();
      setTarget({ key, kind, rect, node: el });
      // A new element starts with the bucket closed on the default level.
      setFillOpen(false);
      setFillIndex(0);
      const value = el.getAttribute('data-edit-value') || '';
      setDraft(value);
      setFieldStyleEdit(null);
      window.setTimeout(() => seedRich(el, value), 0);
      setHint('');
      setBusy(false);
      setAiOpen(false);
      setAiNote('');
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setTarget(null);
      // Ctrl/Cmd+Z = undo, Ctrl/Cmd+Shift+Z or Ctrl+Y = redo. Kept out of the way
      // while typing, so the field's own text history stays untouched.
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = String(e.key || '').toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        postToParent({ action: 'undo' });
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        postToParent({ action: 'redo' });
      }
    };
    const onMessage = (e) => {
      const msg = e.data;
      if (!msg || msg.type !== INLINE_MSG) return;
      if (msg.action === 'saved') {
        setBusy(false);
        // Re-read the page so the panel mirrors what the site now shows.
        window.setTimeout(() => refresh(), 60);
        // The removal ledger is published by the site after it re-renders, which
        // can land after the first read — one later pass keeps the count honest.
        window.setTimeout(() => refresh(), 800);
        // Only a text commit closes the editor — a toolbar click (bold, size…)
        // must keep it open so several styles can be applied in a row.
        if (closeOnSaveRef.current) {
          closeOnSaveRef.current = false;
          setTarget(null);
        }
      } else if (msg.action === 'toggle-panel') {
        // Hosted console pill (Admin → Clients → View → Edit) drives this panel.
        setPanel((v) => !v);
        refresh();
      } else if (msg.action === 'photos-added') {
        setPhotoBusy(false);
        setHint(Number(msg.count) ? `${msg.count} photo${Number(msg.count) > 1 ? 's' : ''} added.` : '');
        window.setTimeout(() => refresh(), 120);
      } else if (msg.action === 'save-verified') {
        clearTimeout(saveTimerRef.current);
        saveBusyRef.current = false;
        setDirty(false);
        setSaveState('saved');
        setHint(msg.ok ? `Saved & verified at ${msg.at}.` : 'Saved — server copy re-synced, press Save again.');
      } else if (msg.action === 'error') {
        clearTimeout(saveTimerRef.current);
        saveBusyRef.current = false;
        setSaveState('idle');
        setBusy(false);
        setAiBusy('');
        setHint(msg.message || 'Could not save');
      } else if (msg.action === 'history') {
        setHistory({ undo: Number(msg.undo) || 0, redo: Number(msg.redo) || 0 });
      } else if (msg.action === 'pages-result') {
        setPages(Array.isArray(msg.pages) ? msg.pages : []);
        setPageAiBusy(false);
        if (msg.note) setHint(msg.note);
        // Open the page that was just created (same React tree, no reload), so
        // the client sees the sections that were built for it straight away.
        if (msg.created) {
          emitEditorEvent('goto-page', { slug: String(msg.created) });
          setAddOpen('');
        }
      } else if (msg.action === 'ai-result') {
        const pending = pendingRef.current;
        if (!pending || msg.requestId !== pending.id) return;
        clearAiTimer();
        pendingRef.current = null;
        setAiBusy('');
        if (pending.mode === 'fill') {
          // The console already saved the whole section and will reload the frame.
          setPanel(false);
          return;
        }
        const value = msg.values?.[pending.key] || Object.values(msg.values || {})[0] || '';
        if (value) {
          setDraft(value);
          setRichValue(value);
          setHint('AI suggestion ready — review it and press Save.');
          setAiOpen(false);
        } else {
          setHint('AI did not return text. Try again.');
        }
      } else if (msg.action === 'ai-error') {
        if (!pendingRef.current || msg.requestId !== pendingRef.current.id) return;
        clearAiTimer();
        pendingRef.current = null;
        setAiBusy('');
        setHint(msg.message || 'AI request failed');
      }
    };
    // ---- Palette element drag: one page-level pipeline ---------------------
    // A palette tile can be released anywhere over the page. The old design only
    // accepted the drop on an already-added section (so an empty page refused
    // everything) and the cancelled drag then fired the tile's click, adding the
    // section at the panel dropdown instead of where the client dropped it.
    const targetAt = (clientY) => {
      const { rows } = readBlocks();
      const holder = blocksHolder();
      if (!holder) return { at: rows.length, before: '', y: 72, rect: null };
      const els = [...holder.querySelectorAll('[data-edit-block]')]
        .map((el) => ({ i: Number(el.getAttribute('data-edit-block')), r: el.getBoundingClientRect() }))
        .filter((x) => Number.isFinite(x.i) && x.r.height > 0)
        .sort((a, b) => a.r.top - b.r.top);
      if (!els.length) {
        const r = holder.getBoundingClientRect();
        return { at: rows.length, before: '', y: Math.max(72, r.top + 48), rect: r };
      }
      // Top half → insert above that section; bottom half or past it → below.
      const hit = els.find((x) => clientY < x.r.top + x.r.height / 2);
      if (hit) return { at: hit.i, before: String(rows[hit.i]?.before || ''), y: hit.r.top, rect: hit.r };
      const last = els[els.length - 1];
      return { at: last.i + 1, before: String(rows[last.i]?.before || ''), y: last.r.bottom, rect: last.r };
    };
    const onPaletteOver = (e) => {
      if (!dragKindRef.current) return; // section/menu reorder keeps its own path
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      const t = targetAt(e.clientY);
      setDropLine((prev) =>
        prev && prev.top === t.y && prev.left === t.rect?.left && prev.width === t.rect?.width && prev.at === t.at
          ? prev
          : { top: t.y, left: t.rect?.left ?? 12, width: t.rect?.width ?? window.innerWidth - 24, at: t.at, before: t.before }
      );
    };
    const onPaletteDrop = (e) => {
      const kind = dragKindRef.current;
      if (!kind) return;
      e.preventDefault();
      droppedRef.current = true;
      const t = targetAt(e.clientY);
      setDropLine(null);
      dragKindRef.current = '';
      addBlock(kind, t.before, t.at);
      // The click that follows the release must not add the section a second time.
      setTimeout(() => {
        dragMovedRef.current = false;
      }, 300);
    };
    // Some webviews cancel a drag without ever firing `drop`; use the release
    // point instead of falling back to the panel's "Where should it go?" value.
    const onPaletteEnd = (e) => {
      const kind = dragKindRef.current;
      setDropLine(null);
      dragKindRef.current = '';
      if (kind && !droppedRef.current && Number(e.clientY) > 0) {
        // Esc / cancelled drag has no pointer, so nothing is added there.
        const t = targetAt(e.clientY);
        addBlock(kind, t.before, t.at);
      }
      setTimeout(() => {
        dragMovedRef.current = false;
      }, 300);
    };

    // Re-scan the editable fields when the page inside the iframe changes.
    const mo = new MutationObserver(() => refresh());
    mo.observe(document.body, { childList: true, subtree: true });

    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('message', onMessage);
    window.addEventListener('dragover', onPaletteOver, true);
    window.addEventListener('drop', onPaletteDrop, true);
    window.addEventListener('dragend', onPaletteEnd, true);
    return () => {
      mo.disconnect();
      clearTimeout(aiTimerRef.current);
      clearTimeout(saveTimerRef.current);
      offBus();
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('site:page-changed', onSitePage);
      window.removeEventListener('dragover', onPaletteOver, true);
      window.removeEventListener('drop', onPaletteDrop, true);
      window.removeEventListener('dragend', onPaletteEnd, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('message', onMessage);
    };
  }, [enabled]);

  // What the "Removed" card lists: this page by default (a section removed on
  // Gallery belongs there, not on Home), with an All-pages escape hatch.
  const removedList = useMemo(
    () =>
      removedItems.filter(
        (row) => removedFilter === 'all' || String(row.page || 'home') === String(sitePage || 'home')
      ),
    [removedItems, removedFilter, sitePage]
  );
  const groups = useMemo(() => {
    const map = new Map();
    fields.forEach((f) => {
      const s = sectionOf(f.key);
      if (!map.has(s)) map.set(s, []);
      map.get(s).push(f);
    });
    // Page order, not a hardcoded list: a section sits where its first element
    // sits in the document, and its rows follow the same top-to-bottom order.
    return [...map.entries()]
      .map(([section, items]) => ({
        section,
        items: [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
        at: Math.min(...items.map((f) => (f.order ?? Number.MAX_SAFE_INTEGER))),
      }))
      .sort(
        (a, b) =>
          a.at - b.at ||
          SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section)
      )
      .map(({ section, items }) => ({ section, items }));
  }, [fields]);

  // Search across every editable element (friendly label + raw key).
  const q = query.trim().toLowerCase();
  const shownGroups = useMemo(() => {
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (f) => f.label.toLowerCase().includes(q) || f.key.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.items.length > 0 || sectionMeta(g.section).label.toLowerCase().includes(q));
  }, [groups, q]);

  if (!enabled) return null;

  const { key, kind, rect } = target || {};
  // A tile inside the theme's gallery grid: its trash icon must remove the photo,
  // not "reset" the slot back to the same stock photo (which looked like a no-op).
  const galleryTileIndex = (() => {
    const holder = target?.node?.closest?.('[data-edit-tile]');
    if (!holder) return null;
    const n = Number(holder.getAttribute('data-edit-tile'));
    return Number.isFinite(n) ? n : null;
  })();
  const galleryTileOwn = Boolean(target?.node?.closest?.('[data-edit-tile-kind="photo"]'));
  // Editing one row of a repeatable list? Then offer add / remove / reorder.
  const listTarget = useMemo(() => {
    const m = /^theme_controls\.lists\.([a-z0-9_]+)\.(\d+)$/.exec(String(key || ''));
    if (!m) return null;
    const list = lists.find((l) => l.key === `theme_controls.lists.${m[1]}`);
    return list ? { list, index: Number(m[2]) } : null;
  }, [key, lists]);
  const width = 360;
  // Open under the element, but never so low that the Save row goes off-screen.
  const autoLeft = rect ? Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) : 12;
  const autoTop = rect ? Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 250)) : 120;
  // Drag the panel anywhere (grab its title bar). Any spot is clamped to the window.
  const [boxPos, setBoxPos] = useState(null);
  const dragRef = useRef(null);
  const left = boxPos ? boxPos.left : autoLeft;
  const top = boxPos ? boxPos.top : autoTop;
  const startDrag = (e) => {
    if (e.button !== 0 || e.target.closest('button, input, select')) return;
    dragRef.current = { x: e.clientX, y: e.clientY, left, top };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const moveDrag = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const h = boxRef.current?.offsetHeight || 240;
    setBoxPos({
      left: Math.max(4, Math.min(d.left + e.clientX - d.x, window.innerWidth - width - 4)),
      top: Math.max(4, Math.min(d.top + e.clientY - d.y, Math.max(4, window.innerHeight - h - 4))),
    });
  };
  const endDrag = () => {
    dragRef.current = null;
  };
  const wordsIn = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
  useEffect(() => {
    setBoxPos(null);
    setFillOpen(false);
  }, [target]);

  // ---- Rich text toolbar: bold / italic / size / colour / align + undo-redo ----
  // Saved on `theme_controls.field_styles.<key>`, so any theme renders it.
  const fieldKeyPath = String(key || '').replace(/\./g, '__');
  const savedFieldStyle = useMemo(() => {
    try {
      return JSON.parse(target?.node?.getAttribute?.('data-edit-style') || '{}') || {};
    } catch {
      return {};
    }
  }, [target]);
  const fieldStyle = fieldStyleEdit || savedFieldStyle;
  // Default 20 words unless the field says otherwise; `maxw: 'off'` = no limit.
  const maxwRaw = fieldStyle.maxw;
  const wordLimit = maxwRaw === 'off' ? 0 : (Number(maxwRaw) || 20);
  const wordLimitValue = maxwRaw === 'off' ? '' : wordLimit;
  const draftWords = wordsIn(draft);
  const overLimit = wordLimit > 0 && draftWords > wordLimit;
  // Selection-level (Word style) formatting lives in the same record as `html`.
  // The editor DOM is uncontrolled; its latest markup is mirrored in a ref so
  // typing never fights React over caret position.
  const richRef = useRef(null);
  const richHtmlRef = useRef('');
  const savedRangeRef = useRef(null);
  const [selActive, setSelActive] = useState({ b: false, i: false, u: false });
  const isBoldText = fieldStyle.b === 1
    ? true
    : fieldStyle.b === 0
      ? false
      : Number(window.getComputedStyle(target?.node || document.body).fontWeight || 400) >= 600;
  const isItalicText = fieldStyle.i === 1
    ? true
    : fieldStyle.i === 0
      ? false
      : window.getComputedStyle(target?.node || document.body).fontStyle === 'italic';
  const saveFieldStyle = (next) => {
    if (!key) return;
    const clean = { ...next };
    Object.keys(clean).forEach((k) => {
      if (clean[k] === '' || clean[k] == null) delete clean[k];
    });
    setFieldStyleEdit(clean);
    saveKey(`theme_controls.field_styles.${fieldKeyPath}`, clean);
  };
  const applyFieldStyle = (patch) => saveFieldStyle({ ...fieldStyle, ...patch });

  // ---- Word-style selection formatting -------------------------------------
  // A formatting click can act on a word selection inside the editor (inline
  // HTML) or on the whole field (CSS). Selection wins; nothing is saved until
  // the client presses Save, so a mis-click is one Undo away.
  const editorSelection = () => {
    const ed = richRef.current;
    if (!ed) return null;
    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    let range = null;
    if (sel && sel.rangeCount) {
      const live = sel.getRangeAt(0);
      if (!live.collapsed && ed.contains(live.commonAncestorContainer)) range = live;
    }
    // Clicking a toolbar button can drop the live selection — reuse the last one.
    if (!range && savedRangeRef.current && ed.contains(savedRangeRef.current.commonAncestorContainer)) {
      range = savedRangeRef.current;
    }
    if (!range) return null;
    return { ed, sel, range };
  };
  const syncRich = () => {
    const ed = richRef.current;
    if (!ed) return;
    richHtmlRef.current = ed.innerHTML;
    setDraft(htmlToText(ed.innerHTML));
    try {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const live = sel.getRangeAt(0);
        if (!live.collapsed && ed.contains(live.commonAncestorContainer)) {
          savedRangeRef.current = live.cloneRange();
        }
      }
      setSelActive({
        b: document.queryCommandState('bold'),
        i: document.queryCommandState('italic'),
        u: document.queryCommandState('underline'),
      });
    } catch {
      /* queryCommandState is best-effort */
    }
  };
  const exec = (cmd) => {
    const hit = editorSelection();
    if (!hit) return false;
    hit.ed.focus();
    try {
      document.execCommand(cmd, false, null);
    } catch {
      return false;
    }
    syncRich();
    setHint('Formatted the selected text — press Save.');
    markEdit();
    return true;
  };
  const wrapSelection = (cssText) => {
    const hit = editorSelection();
    if (!hit) return false;
    hit.ed.focus();
    const span = document.createElement('span');
    span.setAttribute('style', cssText);
    try {
      hit.range.surroundContents(span);
    } catch {
      const frag = hit.range.extractContents();
      span.appendChild(frag);
      hit.range.insertNode(span);
    }
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      const after = document.createRange();
      after.selectNodeContents(span);
      sel.addRange(after);
    }
    savedRangeRef.current = null;
    syncRich();
    setHint('Formatted the selected text — press Save.');
    markEdit();
    return true;
  };
  // Toolbar button for B / I / U: selection first, whole field otherwise.
  const toggleInline = (cmd, styleKey) => {
    if (exec(cmd)) return;
    if (!styleKey) return;
    applyFieldStyle({ [styleKey]: fieldStyle[styleKey] === 1 ? 0 : 1 });
  };
  const toggleUnderline = () => {
    if (exec('underline')) return;
    wrapSelection('text-decoration:underline');
  };
  const applySize = (px) => {
    if (px && wrapSelection(`font-size:${px}px`)) return;
    applyFieldStyle({ size: px ? Number(px) : '' });
  };
  const applyColor = (hex) => {
    if (wrapSelection(`color:${hex}`)) return;
    applyFieldStyle({ color: hex });
  };
  const applyAlign = (dir) => applyFieldStyle({ align: fieldStyle.align === dir ? '' : dir });

  // Seed the editor whenever a different element is opened.
  const seedRich = (el, value) => {
    setFieldStyleEdit(null);
    setSelActive({ b: false, i: false, u: false });
    const ed = richRef.current;
    if (!ed) {
      richHtmlRef.current = '';
      return;
    }
    let raw = {};
    try {
      raw = JSON.parse(el?.getAttribute?.('data-edit-style') || '{}') || {};
    } catch {
      raw = {};
    }
    const html = typeof raw.html === 'string' ? sanitizeRichHtml(raw.html) : '';
    const seed = html || escapeHtml(value);
    ed.innerHTML = seed;
    richHtmlRef.current = seed;
    ed.focus();
    // Put the caret at the end so typing continues the sentence.
    try {
      const range = document.createRange();
      range.selectNodeContents(ed);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch {
      /* focus alone is enough */
    }
  };

  const setRichValue = (text) => {
    const seed = escapeHtml(text);
    if (richRef.current) richRef.current.innerHTML = seed;
    richHtmlRef.current = seed;
  };

  const commitRich = () => {
    let html = sanitizeRichHtml(richHtmlRef.current);
    let text = htmlToText(html || richHtmlRef.current);
    const limit = maxwRaw === 'off' ? 0 : (Number(maxwRaw) || 20);
    if (limit > 0 && wordsIn(text) > limit) {
      text = String(text || '').trim().split(/\s+/).filter(Boolean).slice(0, limit).join(' ');
      html = escapeHtml(text);
      if (richRef.current) richRef.current.innerHTML = html;
      richHtmlRef.current = html;
      setHint(`Trimmed to ${limit} words.`);
    }
    const next = { ...fieldStyle };
    if (html) next.html = html;
    else delete next.html;
    if (html) {
      // Inline spans win over a whole-field weight/italic override.
      delete next.b;
      delete next.i;
    }
    if (JSON.stringify(next) !== JSON.stringify(savedFieldStyle)) {
      saveFieldStyle(next);
    }
    commit(text);
  };

  const undoRedo = (action) => postToParent({ action });

  const jumpTo = (f) => {
    setPanel(false);
    const el = document.querySelector(`[data-edit-key="${CSS.escape(f.key)}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const rect2 = el.getBoundingClientRect();
    setTarget({ key: f.key, kind: f.kind, rect: rect2, node: el });
    const v = el.getAttribute('data-edit-value') || '';
    setDraft(v);
    setFieldStyleEdit(null);
    window.setTimeout(() => seedRich(el, v), 0);
    setHint('');
    setBusy(false);
  };

  // Keep the panel open: scroll the canvas to the section the client picked and
  // flash its outline, so "where am I" is never a mystery.
  const goToSection = (group) => {
    const items = group.items || [];
    const first = items.find((f) => f.kind !== 'image' && f.kind !== 'icon') || items[0];
    if (!first) return;
    const el = document.querySelector(`[data-edit-key="${CSS.escape(first.key)}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const host = el.closest('section, header, footer, [data-edit-block]') || el;
    host.classList.add('site-edit-flash');
    window.setTimeout(() => host.classList.remove('site-edit-flash'), 1500);
  };

  const commit = (value) => {
    markEdit();
    closeOnSaveRef.current = true;
    postToParent({ action: 'update', key, value });
    setBusy(true);
    setTimeout(() => {
      setBusy(false);
      setTarget(null);
    }, 1200);
  };

  /**
   * Switch the page being edited. A route page is navigated client-side by the
   * site (it owns the router) so the panel, the draft and the undo history all
   * survive; an anchor page is simply scrolled into view.
   */
  const goToPage = (row) => {
    const next = typeof row === 'string' ? sitePages.find((r) => r.id === row) : row;
    if (!next) return;
    // Keep an unsaved text edit instead of silently dropping what was typed.
    if (target && draft != null && String(draft) !== String(target.value ?? '')) {
      commit(draft);
    } else {
      setTarget(null);
    }
    if (next.anchor) {
      document.getElementById(next.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setOpenSection(next.anchor);
      setSitePage(next.id);
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent('site:open-page', { detail: { page: next.id } }));
    } catch {
      /* no window (SSR) */
    }
  };

  /**
   * Open one of the client's own pages (Add → Page) for editing. The site routes
   * itself on `site:open-page` — the same event the page chips use — so the
   * iframe is never reloaded and unsaved work survives. If nothing moved, fall
   * back to asking the host, which owns the frame's src.
   */
  const openPageRow = (page) => {
    const slug = String(page?.slug || '').trim();
    const id = String(page?.id || '').trim();
    const wanted = slug || id;
    if (!wanted) return;
    if (target) setTarget(null);
    const stamp = () =>
      `${document.body?.dataset?.sitePage || ''}|${window.location.pathname}${window.location.search}`;
    const before = stamp();
    try {
      window.dispatchEvent(new CustomEvent('site:open-page', { detail: { page: wanted } }));
    } catch {
      /* no window (SSR) */
    }
    window.setTimeout(() => {
      if (stamp() !== before) return;
      postToParent({ action: 'open-page', id, slug });
    }, 350);
  };

  // Logical path of the element being edited (`stats.1` for a stats card, else
  // the field key). `data-edit-path` is set by useSiteInlineEdit for theme copy,
  // so Remove can hide a whole row instead of one word.
  const targetPath = () => {
    const node = target?.node;
    const explicit = String(node?.getAttribute?.('data-edit-path') || '').trim();
    return explicit || String(target?.key || '');
  };

  // ---------- Add / remove: lists, menu links, whole sections ----------
  // `removal` (optional) records the deleted value in the recovery ledger, so
  // the same PUT both applies the change and remembers how to undo it.
  const saveKey = (path, value, removal) => {
    markEdit();
    postToParent({ action: 'update', key: path, value, removal: removal || null });
  };

  // ---------- Repeatable groups (cards, stats, highlights, FAQs, reviews) ----------
  // The panel edits the same array the page published in `data-edit-collection-items`,
  // so a row added here behaves exactly like one added with the on-page + tile.
  // Structural change + the renumbered hidden paths in one PUT. `col.hidden` is
  // published by the page (`data-edit-collection-hidden`), so a "hide card 3"
  // entry can never end up hiding card 2 after a card is deleted.
  const commitCollection = (col, rows, removal, op) => {
    const nextHidden =
      Array.isArray(col.hidden) && col.hidden.length ? shiftHiddenPaths(col.hidden, col.path, op) : null;
    markEdit();
    postToParent({
      action: 'update',
      key: col.path,
      value: rows,
      hidden:
        nextHidden && JSON.stringify(nextHidden) !== JSON.stringify(col.hidden) ? nextHidden : undefined,
      removal: removal || null,
    });
  };
  const addCollectionRow = (col) => {
    if (!canAddRow(col.group, col.items)) return;
    commitCollection(col, addRow(col.group, col.items), null, { type: 'insert', index: col.items.length });
  };
  const removeCollectionRow = (col, index) => {
    if (!canRemoveRow(col.group, col.items)) return;
    const meta = collectionMeta(col.group);
    commitCollection(
      col,
      removeRow(col.items, index),
      {
        kind: 'row',
        label: collectionLabel(col.group, col.items[index], index),
        section: meta.label,
        path: col.path,
        index,
        payload: col.items[index] ?? null,
        page: sitePage,
      },
      { type: 'remove', index }
    );
  };
  const duplicateCollectionRow = (col, index) => {
    if (!canAddRow(col.group, col.items)) return;
    commitCollection(col, duplicateRow(col.group, col.items, index), null, { type: 'duplicate', index });
  };
  const moveCollectionRow = (col, index, delta) => {
    commitCollection(col, moveRow(col.items, index, index + delta), null, {
      type: 'move',
      from: index,
      to: index + delta,
    });
  };
  const scrollToCollectionItem = (col) => {
    const el = document.querySelector(`[data-edit-collection="${col.group}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  /**
   * The repeatable row a whole-row path points at (`programs.3` → card 3).
   *
   * Hiding a whole row is wrong twice over: the index goes stale as soon as a
   * card is added or removed (so the wrong card gets blanked), and the hidden
   * row still renders as an empty shell. A whole-row Remove therefore deletes
   * the row, exactly like the hover trash on the card itself.
   */
  const rowTargetFor = (path) => {
    const row = rowPathGroup(path);
    if (!row) return null;
    // The page publishes the store path (`theme_controls.collections.stats`) while
    // the field path only carries the group (`stats.3`), so match on the suffix too.
    const holder = [...document.querySelectorAll('[data-edit-collection]')].find((el) => {
      const held = String(el.getAttribute('data-edit-collection-path') || '');
      return held === row.group || held.endsWith(`.${row.group}`);
    });
    if (!holder) return null;
    let items = [];
    try {
      items = JSON.parse(holder.getAttribute('data-edit-collection-items') || '[]');
    } catch {
      items = [];
    }
    if (!Array.isArray(items) || !(row.index < items.length)) return null;
    let hidden = [];
    try {
      hidden = JSON.parse(holder.getAttribute('data-edit-collection-hidden') || '[]');
    } catch {
      hidden = [];
    }
    return {
      group: holder.getAttribute('data-edit-collection') || row.group,
      path: row.group,
      index: row.index,
      items,
      hidden: Array.isArray(hidden) ? hidden : [],
    };
  };

  const removeListItem = (list, index) => {    const item = list.items[index];
    saveKey(list.key, list.items.filter((_v, i) => i !== index), {
      kind: 'list_item',
      label: String(item || '').slice(0, 80),
      section: sectionOf(list.key),
      path: list.key,
      index,
      payload: item,
      page: sitePage,
    });
  };
  const moveListItem = (list, index, delta) => {
    const to = index + delta;
    if (to < 0 || to >= list.items.length) return;
    const rows = [...list.items];
    [rows[index], rows[to]] = [rows[to], rows[index]];
    saveKey(list.key, rows);
  };

  // ---------- Photos: WordPress-style gallery (add / remove / reorder) ----------
  const photoList = photoLists[0] || null;
  const savePhotos = (rows, removal) => {
    if (!photoList) return;
    saveKey(
      photoList.path,
      rows.map((row) => ({ url: row.url, caption: row.caption || '' })),
      removal
    );
  };
  const deletePhoto = (index) => {
    if (!photoList) return;
    const row = photoList.items[index] || { url: '', caption: '' };
    // The URL is the only copy of an uploaded photo (it lives in /uploads), so
    // the removed row is kept verbatim and re-inserted at the same index.
    savePhotos(photoList.items.filter((_r, i) => i !== index), {
      kind: 'photo',
      label: String(row.caption || '').trim() || 'Gallery photo',
      section: 'Gallery',
      path: photoList.path,
      index,
      payload: { url: row.url, caption: row.caption || '' },
      page: sitePage,
    });
  };
  const movePhoto = (index, delta) => {
    const to = index + delta;
    if (!photoList || to < 0 || to >= photoList.items.length) return;
    const rows = [...photoList.items];
    [rows[index], rows[to]] = [rows[to], rows[index]];
    savePhotos(rows);
  };
  const addPhotoFiles = (files) => {
    const list = Array.from(files || []).filter((f) => String(f.type || '').startsWith('image/'));
    if (!list.length) return;
    setPhotoBusy(true);
    setHint(`Uploading ${list.length} photo${list.length > 1 ? 's' : ''}…`);
    postToParent({ action: 'photo-add', key: photoList?.path || 'photos', files: list });
  };
  // Theme grid tiles (stock photos included) — deleting one hides it for good.
  const hideTile = (index, own = galleryTileOwn) => {
    if (own) {
      // Uploaded row → drop it from `photos` (index matches the photo list).
      deletePhoto(index);
      return;
    }
    const hidden = new Set(galleryTiles.hidden || []);
    hidden.add(index);
    const tile = (galleryTiles.tiles || []).find((t) => Number(t.i) === Number(index));
    // A stock tile is only hidden by index, so the ledger stores that index —
    // restoring means dropping it from `hidden_*` again.
    saveKey(galleryTiles.path, [...hidden].sort((a, b) => a - b), {
      kind: 'tile',
      label: String(tile?.alt || '').trim() || 'Gallery photo',
      section: 'Gallery',
      path: galleryTiles.path,
      index,
      payload: { index },
      page: sitePage,
    });
  };
  const restoreTiles = () => saveKey(galleryTiles.path, []);

  // ---------- Removed list: put back what was deleted earlier ----------
  // The removed element is already gone from the DOM, so the host replays the
  // ledger entry (lib/siteRestore) and saves once; the site re-renders from it.
  const restoreRemoved = (entry) => {
    if (!entry) return;
    markEdit();
    postToParent({ action: 'restore-removed', entry });
    setHint(`Restoring “${describeRemoval(entry).label}”…`);
    window.setTimeout(refresh, 900);
  };
  const restoreAllRemoved = () => {
    markEdit();
    // Restore exactly what the card lists (this page, or every page).
    postToParent({ action: 'restore-all-removed', entries: removedList });
    setHint('Bringing back every removed element…');
    window.setTimeout(refresh, 1400);
  };

  const saveNav = (rows, removal) => {
    saveKey(
      'theme_controls.nav',
      rows.map((row, index) => ({ ...row, order: index, visible: row.visible !== false })),
      removal
    );
    // The panel mirrors the live navbar, so re-read it once the parent has saved
    // and the menu re-rendered — otherwise the row numbers look stale.
    window.setTimeout(() => refresh(), 700);
  };
  // Navbar menu rows, in the order the live site shows them.
  const menuMenu = navMenus.find((m) => m.spot === 'menu') || navMenus[0];
  const menuRows = Array.isArray(menuMenu?.rows) ? menuMenu.rows : [];

  const addMenuLink = () => {
    const label = newLink.label.trim();
    if (!label) return;
    const rows = menuRows;
    let n = 1;
    const used = new Set(rows.map((r) => r.id));
    while (used.has(`nav_custom_${n}`)) n += 1;
    const href = newLink.href.trim() || '#contact';
    saveNav([...rows, { id: `nav_custom_${n}`, label, href, visible: true, custom: true }]);
    setNewLink({ label: '', href: '' });
  };
  const removeMenuItem = (rows, id) => {
    const row = rows.find((r) => r.id === id);
    const index = rows.findIndex((r) => r.id === id);
    // Kept for the "Removed" list — a custom link is deleted outright, so this
    // row is the only copy left anywhere.
    const removal = row
      ? {
          kind: 'nav',
          label: String(row.label || '').trim() || 'Menu link',
          section: 'Navbar & menu',
          path: 'theme_controls.nav',
          index: Math.max(0, index),
          payload: row,
          page: sitePage,
        }
      : null;
    // Clicking the bin on an already-removed row brings it back.
    if (row && row.visible === false) {
      saveNav(rows.map((r) => (r.id === id ? { ...r, visible: true } : r)));
      setHint('Back in the menu.');
      return;
    }
    // A custom link is the client's own row — deleting it really deletes it.
    // Anything the renderer builds by itself (pages, built-in sections) can
    // only be hidden, so it is marked `visible:false` instead of being dropped
    // (dropping it made the delete look broken — the link simply came back).
    if (String(id).startsWith('nav_custom_')) {
      saveNav(rows.filter((r) => r.id !== id), removal);
      setHint('Link deleted.');
      return;
    }
    saveNav(rows.map((r) => (r.id === id ? { ...r, visible: false } : r)), removal);
    setHint('Removed from the menu. Click the bin (or the eye) to bring it back.');
  };

  const reorderNav = (from, to) => {
    if (from === to || from == null || to == null) return;
    const rows = [...menuRows];
    if (from < 0 || from >= rows.length || to < 0 || to >= rows.length) return;
    const [row] = rows.splice(from, 1);
    rows.splice(to, 0, row);
    saveNav(rows);
    // The panel mirrors the rendered bar, so show the new order immediately
    // instead of waiting for the parent to round-trip.
    setNavMenus((prev) =>
      prev.map((m) => (m === menuMenu || m.spot === 'menu' ? { ...m, rows } : m))
    );
  };
  const toggleNavVisible = (id, visible) =>
    saveNav(menuRows.map((row) => (row.id === id ? { ...row, visible } : row)));

  const addBlock = (kind, beforeOverride, at) => {
    const anchor = beforeOverride === undefined ? addBefore || '' : String(beforeOverride || '');
    const { rows, path } = readBlocks();
    const block = { ...makeBlock(kind, readCategory()), before: anchor };
    // A palette element dropped on a section is inserted WHERE it was dropped,
    // not blindly at the end (the drop reports `at` = hovered index + 1).
    const pos = Number.isInteger(at) && at >= 0 && at <= rows.length ? at : rows.length;
    const next = [...rows.slice(0, pos), block, ...rows.slice(pos)];
    saveKey(path, next);
    // Keep the panel open so several sections can be added in one go.
    setAdded(next);
    const where = anchor ? `above ${placementLabel(anchor)}` : 'at the end';
    setHint(`“${blockPlain(kind)[0]}” added ${where}.`);
    // Jump the canvas to the new section so the client sees where it landed.
    window.setTimeout(() => {
      const el = document.querySelector(`[data-edit-block="${pos}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 500);
  };
  const moveBlockTo = (index, anchor) => {
    const { rows, path } = readBlocks();
    const next = rows.map((row, i) => (i === index ? { ...row, before: anchor || '' } : row));
    saveKey(path, next);
    setHint(anchor ? `Section moved above ${placementLabel(anchor)}.` : 'Section moved to the end of the page.');
  };

  // ---------- Theme-level design: brand colour + font ----------
  const saveBrand = (hex) => {
    const value = /^#[0-9a-fA-F]{6}$/.test(String(hex || '')) ? String(hex).toLowerCase() : '';
    setSiteStyle((v) => ({ ...v, brandColor: value }));
    saveKey('theme_controls.brand_color', value);
    setHint(value ? `Brand colour updated to ${value}.` : 'Brand colour reset to the theme default.');
  };
  const saveFont = (patch) => {
    const next = { ...siteStyle.font, ...patch };
    // "Theme default" must clear the family so the theme's own font returns.
    if (!next.family || next.family === 'default') next.family = '';
    setSiteStyle((v) => ({ ...v, font: next }));
    saveKey('theme_controls.font', next);
    setHint(`Typography updated — ${next.family ? 'applied' : 'back to the theme font'}.`);
  };
  const requestSave = () => {
    if (saveBusyRef.current) return;
    saveBusyRef.current = true;
    setSaveState('saving');
    setHint('Saving and checking every change…');
    postToParent({ action: 'save-now' });
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      if (!saveBusyRef.current) return;
      saveBusyRef.current = false;
      setSaveState('idle');
      setHint('Save did not confirm — check the connection and try again.');
    }, 15000);
  };
  // Per-section look: one curated tone + one font token + optional custom
  // background / text hex per rendered section.
  const saveSectionSkin = (id, patch) => {
    const current = siteStyle.sectionStyle || {};
    // Partial rows are the point: a client may set ONLY a background colour and
    // keep the theme's tone/font, so the row survives unless everything is blank.
    const row = { tone: 'inherit', font: 'inherit', ...(current[id] || {}), ...patch };
    const filled =
      row.tone !== 'inherit' ||
      row.font !== 'inherit' ||
      Boolean(row.bg) ||
      Boolean(row.ink);
    const next = { ...current };
    if (!filled) delete next[id];
    else next[id] = row;
    setSiteStyle((v) => ({ ...v, sectionStyle: next }));
    saveKey('theme_controls.section_style', next);
    setHint('Section style updated.');
  };
  // Show / hide one built-in section (the two shared bars today). Same key the
  // renderer reads (`theme_controls.sections[id]`), so no extra renderer branch.
  const saveSectionShown = (id, shown) => {
    const next = { ...(siteStyle.sections || {}) };
    if (shown) delete next[id];
    else next[id] = false;
    setSiteStyle((v) => ({ ...v, sections: next }));
    saveKey('theme_controls.sections', next);
    setHint(shown ? 'Bar shown again.' : 'Bar hidden — Restore it any time from Removed.');
  };
  // Per-section styling: one curated font token + one colour token.
  const saveBlockStyle = (index, patch) => {
    const { rows, path } = readBlocks();
    const next = rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
    saveKey(path, next);
    setAdded(next);
  };
  const removeBlock = (index) => {
    const { rows, path } = readBlocks();
    const row = rows[index] || null;
    saveKey(path, rows.filter((_b, i) => i !== index), {
      kind: 'block',
      label: String(row?.title || row?.heading || row?.kind || 'Section').slice(0, 80),
      section: 'Added sections',
      path,
      index,
      payload: row,
      page: sitePage,
    });
  };

  // ---------- Paint bucket: fill a background from the text toolbar ----------
  // PowerPoint-style: the bucket sits in the text toolbar beside Bold / Italic /
  // size / text colour, and offers two levels — the text itself and the whole
  // section band. Both write the same keys the Theme tab writes, so a fill is
  // never a one-off DOM patch:
  //   text/element → theme_controls.field_styles.<key>.bg
  //   added block  → blocks[i].bg
  //   whole band   → theme_controls.section_style.<id>.bg
  const FILL_SWATCHES = [
    '#ffffff', '#f8fafc', '#0f172a', '#1e3a8a',
    '#0f766e', '#166534', '#b91c1c', '#7c2d12',
    '#f59e0b', '#fde68a', '#dbeafe', '#dcfce7',
    '#fee2e2', '#ede9fe', '#f1f5f9', '#475569',
  ];
  const fillCandidatesFor = (el) => {
    const out = [];
    const field = el?.closest?.('[data-edit-key]');
    if (field) {
      out.push({ kind: 'field', key: field.getAttribute('data-edit-key'), label: 'This text', node: field });
    }
    // The outermost band wins: a theme section, else a client-added block.
    const skin = el?.closest?.('[data-skin]');
    if (skin) {
      out.push({ kind: 'section', key: skin.getAttribute('data-skin'), label: 'Whole section', node: skin });
    } else {
      const block = el?.closest?.('[data-edit-block]');
      if (block) {
        out.push({
          kind: 'block',
          key: Number(block.getAttribute('data-edit-block')),
          label: 'Whole section',
          node: block,
        });
      }
    }
    return out;
  };
  const currentFill = (cand) => {
    if (!cand) return '';
    try {
      if (cand.kind === 'field') {
        const raw = JSON.parse(cand.node.getAttribute('data-edit-style') || '{}') || {};
        return String(raw.bg || '');
      }
      if (cand.kind === 'block') {
        const { rows } = readBlocks();
        return String(rows[cand.key]?.bg || '');
      }
      return String((siteStyle.sectionStyle || {})[cand.key]?.bg || '');
    } catch {
      return '';
    }
  };
  // `hex` empty = remove the fill and go back to the theme's own colour.
  const applyFill = (cand, hex) => {
    if (!cand) return;
    const clean = /^#[0-9a-f]{6}$/i.test(String(hex || '')) ? String(hex).toLowerCase() : '';
    if (cand.kind === 'field') {
      let raw = {};
      try {
        raw = JSON.parse(cand.node.getAttribute('data-edit-style') || '{}') || {};
      } catch {
        raw = {};
      }
      const next = { ...raw };
      if (clean) next.bg = clean;
      else delete next.bg;
      Object.keys(next).forEach((k) => {
        if (next[k] === '' || next[k] == null) delete next[k];
      });
      saveKey(`theme_controls.field_styles.${String(cand.key).replace(/\./g, '__')}`, next);
    } else if (cand.kind === 'block') {
      const { rows, path } = readBlocks();
      saveKey(
        path,
        rows.map((row, i) => {
          if (i !== cand.key) return row;
          const next = { ...row };
          if (clean) next.bg = clean;
          else delete next.bg;
          return next;
        })
      );
    } else {
      const currentMap = siteStyle.sectionStyle || {};
      const row = { ...(currentMap[cand.key] || {}) };
      if (clean) row.bg = clean;
      else delete row.bg;
      const next = { ...currentMap };
      const stillUsed = Object.keys(row).some((k) => row[k] && row[k] !== 'inherit');
      if (stillUsed) next[cand.key] = row;
      else delete next[cand.key];
      setSiteStyle((v) => ({ ...v, sectionStyle: next }));
      saveKey('theme_controls.section_style', next);
    }
    setHint(clean ? 'Colour filled — it saves with your changes.' : 'Colour reset to the theme default.');
  };
  // Levels offered for the element currently open in the editor.
  const fillCandidates = fillCandidatesFor(target?.node);

  // The fill popover is absolutely positioned inside the editor panel, so an
  // open near the right edge used to spill out and add a horizontal scrollbar.
  // Measure once on open and clamp the popover inside the panel's padding box.
  const toggleFill = () => {
    if (fillOpen) {
      setFillOpen(false);
      return;
    }
    const btn = fillBtnRef.current?.getBoundingClientRect();
    const panel = boxRef.current?.getBoundingClientRect();
    if (btn && panel) {
      const gap = 8;
      const popW = Math.min(212, Math.max(168, panel.width - gap * 2));
      // The wrapper is `relative`, so the offset is measured from the button.
      const minLeft = panel.left + gap - btn.left;
      const maxLeft = panel.right - gap - popW - btn.left;
      setFillAnchor({ left: Math.max(minLeft, Math.min(0, maxLeft)), width: popW });
    }
    setFillOpen(true);
  };

  // ---------- Pages: Add / Remove / Reorder (WordPress-style, id-addressed) ----------
  // The slug is never typed: it is derived from the page name and kept unique,
  // so a non-technical user only ever writes "Fee Structure".
  const autoSlug = (label, rows = pages) => {
    const base = cleanSlug(label) || 'page';
    let slug = base;
    let n = 2;
    while (rows.some((p) => p.slug === slug)) {
      slug = `${base}-${n}`;
      n += 1;
    }
    return slug;
  };
  const pageDraft = newPage.label.trim() ? autoSlug(newPage.label) : '';

  const addPage = ({ withAi = true } = {}) => {
    const label = newPage.label.trim();
    if (!label) return;
    const slug = autoSlug(label);
    const sections = Array.isArray(newPage.sections) && newPage.sections.length
      ? newPage.sections
      : suggestSections(label);
    if (withAi) {
      setPageAiBusy(true);
      setHint(`Building “${label}” — ${sections.length} sections, written by AI…`);
    }
    markEdit();
    postToParent({
      action: 'page-add',
      label,
      slug,
      // Empty brief is fine: the AI writes from the page name + site context.
      brief: newPage.brief.trim(),
      tone: aiTone,
      sections,
      ai: withAi,
    });
    setNewPage({ label: '', brief: '', step: 1, sections: null });
    if (!withAi) setHint(`Page “${label}” added with ${sections.length} empty sections — click any text to write it.`);
  };
  const removePage = (id) => {
    setPages((rows) => rows.filter((p) => p.id !== id));
    markEdit();
    postToParent({ action: 'page-remove', id });
  };
  const savePages = (rows) => {
    const next = rows.map((row, index) => ({ ...row, order: index }));
    setPages(next);
    saveKey('theme_controls.pages', next);
  };
  const duplicatePage = (page) => {
    const rows = pages.map((p) => ({ ...p }));
    const copy = {
      ...page,
      id: `${page.id}_copy_${Date.now().toString(36).slice(-3)}`,
      slug: autoSlug(`${page.slug}-copy`),
      label: `${page.label} copy`.slice(0, 60),
    };
    savePages([...rows, copy]);
    setHint(`Duplicated “${page.label}”.`);
  };
  const togglePageVisible = (page) => {
    savePages(pages.map((p) => (p.id === page.id ? { ...p, visible: p.visible === false } : p)));
  };
  const reorderPages = (from, to) => {
    if (from == null || to == null || from === to) return;
    const rows = [...pages];
    const [row] = rows.splice(from, 1);
    rows.splice(to, 0, row);
    savePages(rows);
  };
  const reorderBlocks = (from, to) => {
    const { rows, path } = readBlocks();
    if (from == null || to == null || from === to || to < 0 || to >= rows.length) return;
    const next = [...rows];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    saveKey(path, next);
    setAdded(next);
  };
  // ---------- AI: Write with AI (one field) ----------
  const askAi = (mode) => {
    if (!target || (kind !== 'text' && kind !== 'longtext')) return;
    const id = (aiSeq.current += 1);
    pendingRef.current = { id, mode, key };
    setAiBusy('field');
    setHint('');
    armAiTimeout(id);
    postToParent({
      action: 'ai',
      requestId: id,
      mode,
      section: sectionOf(key),
      tone: aiTone,
      instruction: [aiNote, wordLimit > 0 ? `Keep it under ${wordLimit} words.` : ''].filter(Boolean).join(' '),
      fields: [{ key, label: fieldLabel(key), kind, current: draft }],
    });
  };

  // ---------- AI: Fill with AI (whole section) ----------
  const fillSection = (group) => {
    const items = (group.items || []).filter((f) => f.kind !== 'image' && f.kind !== 'icon');
    if (!items.length) return;
    const id = (aiSeq.current += 1);
    pendingRef.current = { id, mode: 'fill', key: '' };
    setAiBusy(group.section);
    setHint('');
    armAiTimeout(id);
    postToParent({
      action: 'ai',
      requestId: id,
      mode: 'fill',
      section: group.section,
      tone: aiTone,
      instruction: aiNote,
      fields: items.map((f) => ({
        key: f.key,
        label: f.label,
        kind: f.kind,
        current: document.querySelector(`[data-edit-key="${CSS.escape(f.key)}"]`)?.getAttribute('data-edit-value') || '',
      })),
    });
  };

  const onPickFile = (file) => {
    if (!file) return;
    setBusy(true);
    setHint('Uploading…');
    markEdit();
    postToParent({ action: 'image-file', key, file });
  };

  return createPortal(
    <>
      <style>{`
        .site-edit-hit{cursor:text;outline:1px dashed rgba(238,99,48,.5);outline-offset:2px;border-radius:3px;transition:outline-color .15s,background .15s}
        .site-edit-hit:hover{outline:2px solid #EE6330;background:rgba(238,99,48,.09)}
        .site-edit-empty{opacity:.55;font-style:italic;font-size:.85em}
        [data-edit-kind="image"]{cursor:pointer}
        [data-edit-kind="image"]:hover{outline:3px solid #EE6330;outline-offset:-3px}
        .site-edit-icon{display:inline-flex;align-items:center;justify-content:center;cursor:pointer;outline:1px dashed rgba(238,99,48,.5);outline-offset:2px;border-radius:4px}
        .site-edit-icon:hover{outline:2px solid #EE6330;background:rgba(238,99,48,.09)}
        .site-edit-flash{outline:3px solid #EE6330 !important;outline-offset:-3px;transition:outline-color .2s}
      `}</style>

      {/* Where the palette element will land. Follows the cursor over ANY part
          of the page, so an empty page accepts a drop too. */}
      {dropLine ? (
        <div
          data-edit-ui="1"
          className="fixed pointer-events-none z-[10000]"
          style={{ top: Math.max(0, dropLine.top - 2), left: Math.max(0, dropLine.left), width: Math.max(80, dropLine.width) }}
        >
          <div className="h-1 rounded-full bg-[#EE6330] shadow-[0_0_0_2px_rgba(238,99,48,.25)]" />
          <div className="absolute -top-5 left-0 rounded bg-[#EE6330] px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-white shadow">
            Drop here
          </div>
        </div>
      ) : null}

      {/* One compact toggle — the panel itself holds Elements / Add / AI tone.
          When the theme is opened as its own page, ThemePreviewPage renders the
          single combined pill, so this one stays hidden. */}
      {!ownChrome && (
      <button
        data-edit-panel="1"
        type="button"
        onClick={() => { setPanel((v) => !v); refresh(); }}
        title="Editing live — click to open the element list, the menu, or add sections"
        className={`fixed left-1/2 -translate-x-1/2 top-3 z-[10000] inline-flex items-center gap-1.5 rounded-full pl-2.5 pr-3 py-1.5 text-[11px] font-bold shadow-xl transition-colors ${
          panel ? 'bg-[#EE6330] text-white' : 'bg-[#0f172a] text-white hover:bg-slate-800'
        }`}
        style={{ fontFamily: 'Inter, system-ui, sans-serif' }}
      >
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
        </span>
        Editing
      </button>
      )}

      {/* Right fields panel — every editable element, grouped */}
      {panel && (
        <div
          data-edit-panel="1"
          className="fixed right-3 top-16 bottom-3 z-[9999] w-[300px] rounded-xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
          style={{ fontFamily: 'Inter, system-ui, sans-serif' }}
        >
          <div className="border-b border-slate-100 bg-white px-2.5 pb-1.5 pt-2">
            <div className="flex items-center justify-between">
              <p className="text-[9px] font-black uppercase tracking-[0.16em] text-slate-400">Design</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => undoRedo('undo')}
                  disabled={!history.undo}
                  title="Undo (Ctrl+Z)"
                  className="h-5 w-5 rounded inline-flex items-center justify-center text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                >
                  <Undo2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => undoRedo('redo')}
                  disabled={!history.redo}
                  title="Redo (Ctrl+Shift+Z)"
                  className="h-5 w-5 rounded inline-flex items-center justify-center text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                >
                  <Redo2 className="h-3 w-3" />
                </button>
                {/* The standalone page already renders this Save in its top pill. */}
                {!ownChrome && (
                  <button
                    type="button"
                    onClick={requestSave}
                    disabled={!dirty || saveState === 'saving'}
                    title={dirty ? 'Save and verify every change on this site' : 'Everything is saved'}
                    className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-bold transition ${
                      saveState === 'saving'
                        ? 'bg-slate-900 text-white'
                        : dirty
                          ? 'bg-slate-900 text-white hover:bg-slate-700'
                          : 'cursor-default bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {saveState === 'saving' ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    ) : (
                      <Check className="h-2.5 w-2.5" />
                    )}
                    {saveState === 'saving' ? 'Saving' : dirty ? 'Save' : 'Saved'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPanel(false)}
                  title="Close"
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-0.5 rounded-lg bg-slate-100 p-0.5">
              {[
                { id: 'fields', label: 'Elements', Icon: SlidersHorizontal },
                { id: 'add', label: 'Add', Icon: Plus },
                { id: 'theme', label: 'Theme', Icon: Palette },
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center justify-center gap-1 rounded-md px-1 py-1.5 text-[10px] font-bold transition ${
                    tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <Icon className="h-3 w-3" /> {label}
                </button>
              ))}
            </div>
            {/* Page switcher: one chip per page this site really has (Home,
                About, Academics, Notices, custom pages…), so every page can be
                edited the same way Home is. Hidden when the theme is a single
                page, because then there is nothing to switch to. */}
            {sitePages.length > 1 && (
              <div className="mt-1 flex gap-1 overflow-x-auto pb-0.5">
                {sitePages.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => goToPage(row)}
                    title={`Edit the ${row.label} page`}
                    className={`shrink-0 rounded-md px-1.5 py-1 text-[9px] font-bold transition ${
                      row.id === sitePage
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {row.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {tab === 'add' ? (
            <div className="flex-1 overflow-y-auto p-2 space-y-2.5">
              {/* WHAT DO YOU WANT TO ADD — one choice at a time */}
              <section className="rounded-xl border border-slate-200 bg-white p-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Add</p>
                <div className="mt-1.5 grid grid-cols-1 gap-1.5">
                  {ADD_TYPES.map(({ id, label, hint, Icon }) => {
                    const on = addOpen === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setAddOpen(on ? '' : id)}
                        className={`flex items-start gap-2 rounded-lg border px-2 py-2 text-left transition ${
                          on ? 'border-[#EE6330] bg-orange-50' : 'border-slate-200 hover:border-[#EE6330] hover:bg-orange-50'
                        }`}
                      >
                        <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${on ? 'text-[#EE6330]' : 'text-slate-400'}`} />
                        <span className="min-w-0">
                          <span className="block text-[10px] font-bold text-slate-700">{label}</span>
                          <span className="block text-[9px] leading-tight text-slate-400">{hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* NEW PAGE — step 1: name · step 2: pick the sections the page is built from */}
              {addOpen === 'page' && (
                <section className="overflow-hidden rounded-xl border border-orange-200 bg-orange-50/50">
                  <div className="flex items-center justify-between border-b border-orange-100 bg-white/70 px-2.5 py-1.5">
                    <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-[#c2461c]">
                      <FilePlus className="w-3 h-3" /> New page
                      <span className="ml-1 rounded-full bg-orange-100 px-1 text-[8px] font-bold text-[#c2461c]">
                        step {newPage.step} of 2
                      </span>
                    </p>
                    <button
                      type="button"
                      title="Close"
                      onClick={() => {
                        setAddOpen('');
                        setNewPage({ label: '', brief: '', step: 1, sections: null });
                      }}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>

                  {newPage.step === 1 ? (
                    <div className="space-y-1.5 p-2">
                      <input
                        value={newPage.label}
                        onChange={(e) => setNewPage((v) => ({ ...v, label: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' || !newPage.label.trim()) return;
                          setNewPage((v) => ({ ...v, step: 2, sections: suggestSections(v.label) }));
                        }}
                        placeholder="What should the page be called?"
                        className="w-full rounded-md border border-slate-200 px-2 py-1.5 text-[11px] focus:border-[#EE6330] focus:outline-none"
                      />
                      <p className="px-0.5 text-[9px] text-slate-500">
                        {newPage.label.trim() ? (
                          <>Link: <span className="font-semibold text-slate-700">/{pageDraft}</span></>
                        ) : (
                          'Link is created from the name.'
                        )}
                      </p>
                      <button
                        type="button"
                        disabled={!newPage.label.trim()}
                        onClick={() =>
                          setNewPage((v) => ({ ...v, step: 2, sections: v.sections || suggestSections(v.label) }))
                        }
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#EE6330] px-2 py-2 text-[10px] font-bold text-white shadow-sm hover:bg-[#d9541f] disabled:opacity-40"
                      >
                        Next — choose sections
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5 p-2">
                      <p className="px-0.5 text-[9px] font-semibold text-slate-600">
                        “{newPage.label}” · pick the sections this page should have
                      </p>
                      <div className="grid grid-cols-2 gap-1">
                        {PAGE_SECTIONS.map((s) => {
                          const on = (newPage.sections || []).includes(s.kind);
                          return (
                            <button
                              key={s.kind}
                              type="button"
                              onClick={() =>
                                setNewPage((v) => {
                                  const cur = v.sections || [];
                                  return {
                                    ...v,
                                    sections: on ? cur.filter((k) => k !== s.kind) : [...cur, s.kind].slice(0, 6),
                                  };
                                })
                              }
                              className={`rounded-lg border px-1.5 py-1 text-left transition ${
                                on
                                  ? 'border-[#EE6330] bg-white ring-1 ring-orange-200'
                                  : 'border-slate-200 bg-white/60 hover:border-[#EE6330]'
                              }`}
                            >
                              <span className="flex items-center gap-1 text-[9px] font-bold text-slate-700">
                                <span
                                  className={`flex h-3 w-3 items-center justify-center rounded border ${
                                    on ? 'border-[#EE6330] bg-[#EE6330] text-white' : 'border-slate-300 text-transparent'
                                  }`}
                                >
                                  <Check className="h-2 w-2" />
                                </span>
                                {s.label}
                              </span>
                              <span className="pl-4 text-[8px] leading-tight text-slate-400">{s.hint}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="px-0.5 text-[8px] text-slate-400">
                        {(newPage.sections || []).length} of 6 selected — the AI writes every selected section.
                      </p>
                      <textarea
                        value={newPage.brief}
                        onChange={(e) => setNewPage((v) => ({ ...v, brief: e.target.value }))}
                        rows={2}
                        placeholder="Anything specific? (optional)"
                        className="w-full resize-none rounded-md border border-slate-200 px-2 py-1.5 text-[11px] focus:border-[#EE6330] focus:outline-none"
                      />
                      <select
                        value={aiTone}
                        onChange={(e) => setAiTone(e.target.value)}
                        title="How the AI should write"
                        className="w-full rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[9px] font-semibold text-slate-600"
                      >
                        {AI_TONES.map((tone) => (
                          <option key={tone.id} value={tone.id}>{tone.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!newPage.label.trim() || pageAiBusy}
                        onClick={() => addPage({ withAi: true })}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#EE6330] px-2 py-2 text-[10px] font-bold text-white shadow-sm hover:bg-[#d9541f] disabled:opacity-40"
                      >
                        {pageAiBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                        Create page with AI
                      </button>
                      <div className="flex items-center gap-2 px-0.5">
                        <button
                          type="button"
                          disabled={pageAiBusy}
                          onClick={() => setNewPage((v) => ({ ...v, step: 1 }))}
                          className="text-[9px] font-semibold text-slate-500 hover:text-slate-800 disabled:opacity-40"
                        >
                          ← Back
                        </button>
                        <button
                          type="button"
                          disabled={pageAiBusy}
                          onClick={() => addPage({ withAi: false })}
                          className="ml-auto text-[9px] font-semibold text-slate-500 underline decoration-dotted hover:text-slate-700 disabled:opacity-40"
                        >
                          create without AI
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* PAGES ALREADY ON THE SITE */}
              {addOpen === 'page' && pages.length > 0 && (
                <section className="overflow-hidden rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
                      <Layers className="w-3 h-3" /> Pages on your site
                    </p>
                    <span className="rounded-full bg-slate-200 px-1.5 text-[9px] font-bold text-slate-600">{pages.length}</span>
                  </div>
                  <div className="space-y-1 p-2">
                    {pages.map((page, i) => (
                      <div
                        key={page.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', `page:${i}`);
                          setDrag({ kind: 'page', index: i });
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const m = /^page:(\d+)$/.exec(String(e.dataTransfer.getData('text/plain') || ''));
                          const from = m ? Number(m[1]) : drag?.kind === 'page' ? drag.index : null;
                          if (from != null) reorderPages(from, i);
                          setDrag(null);
                        }}
                        onDragEnd={() => setDrag(null)}
                        className={`flex items-center gap-1 rounded-md border bg-white px-1 py-1 ${
                          drag?.kind === 'page' && drag.index === i ? 'border-[#EE6330] opacity-60' : 'border-slate-200'
                        }`}
                      >
                        <GripVertical className="w-3 h-3 shrink-0 cursor-grab text-slate-300" />
                        <span className="min-w-0 flex-1 truncate text-[10px] text-slate-700">
                          {page.label}
                          <span className="ml-1 text-slate-400">/{page.slug}</span>
                        </span>
                        <button type="button" title="Open this page" onClick={() => openPageRow(page)} className="px-0.5 text-slate-400 hover:text-[#c2461c]">
                          <Link2 className="w-3 h-3" />
                        </button>
                        <button type="button" title="Duplicate" onClick={() => duplicatePage(page)} className="px-0.5 text-slate-400 hover:text-slate-700">
                          <Copy className="w-3 h-3" />
                        </button>
                        <button type="button" title={page.visible === false ? 'Show in menu' : 'Hide from menu'} onClick={() => togglePageVisible(page)} className="px-0.5 text-slate-400 hover:text-slate-700">
                          {page.visible === false ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        </button>
                        <button type="button" title="Remove this page" onClick={() => removePage(page.id)} className="px-0.5 text-slate-400 hover:text-red-600">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* SECTIONS on the page you are viewing */}
              {addOpen === 'section' && (
              <section className="overflow-hidden rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-2.5 py-1.5">
                  <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
                    <Blocks className="w-3 h-3" /> Add a section
                  </p>
                  <div className="flex items-center gap-1">
                    <span className="rounded-full bg-slate-200 px-1.5 text-[9px] font-bold text-slate-600">{added.length}</span>
                    <button type="button" title="Close" onClick={() => setAddOpen('')} className="text-slate-400 hover:text-slate-700">
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="p-2">
                  <label className="block px-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Where should it go?
                  </label>
                  <select
                    value={addBefore}
                    onChange={(e) => setAddBefore(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 focus:border-[#EE6330] focus:outline-none"
                  >
                    {placements.map((p) => (
                      <option key={p.id || 'end'} value={p.id}>
                        Above {p.label || p.id}
                      </option>
                    ))}
                    <option value="">At the end of the page</option>
                  </select>
                  <p className="mt-1 px-0.5 text-[9px] text-slate-400">Tap a layout to insert it — or drag it onto the page.</p>
                  {/* Widget library filters: one chip per category + a search box,
                      so 33 elements stay findable instead of a long scroll. */}
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {BLOCK_GROUPS.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setBlockGroup(g.id)}
                        className={`rounded-full px-2 py-0.5 text-[9px] font-bold transition ${
                          blockGroup === g.id
                            ? 'bg-[#EE6330] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                  <input
                    value={blockQuery}
                    onChange={(e) => setBlockQuery(e.target.value)}
                    placeholder="Search elements…"
                    className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[10px] text-slate-700 placeholder:text-slate-400 focus:border-[#EE6330] focus:outline-none"
                  />
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                    {visibleBlocks.map((b) => (
                      <button
                        key={b.kind}
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'copy';
                          e.dataTransfer.setData('text/plain', `element:${b.kind}`);
                          // The in-frame payload is unreliable, so the pipeline
                          // reads the element kind from this ref instead.
                          dragKindRef.current = b.kind;
                          droppedRef.current = false;
                          dragMovedRef.current = true;
                        }}
                        onDragEnd={() => {
                          // Cleanup belongs to the window-level dragend handler,
                          // which also clears the click guard a moment later.
                        }}
                        onClick={() => {
                          // A cancelled drag used to land here and insert the
                          // section at the panel dropdown. Only a real click adds.
                          if (dragMovedRef.current) {
                            dragMovedRef.current = false;
                            return;
                          }
                          addBlock(b.kind);
                        }}
                        title={`Add ${blockPlain(b.kind)[0]} — or drag it onto the page`}
                        className="cursor-grab rounded-lg border border-slate-200 px-1.5 py-1.5 text-left transition hover:border-[#EE6330] hover:bg-orange-50 active:cursor-grabbing"
                      >
                        <SectionWireframe kind={b.kind} />
                        <span className="mt-1 block text-[10px] font-bold text-slate-700">{blockPlain(b.kind)[0]}</span>
                      </button>
                    ))}
                  </div>
                  {visibleBlocks.length === 0 && (
                    <p className="mt-1.5 rounded-lg bg-slate-50 px-2 py-3 text-center text-[10px] font-semibold text-slate-400">
                      Nothing matches that search.
                    </p>
                  )}
                  {added.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {added.map((b, i) => (
                        <div
                          key={b.id || i}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', `block:${i}`);
                            setDrag({ kind: 'block', index: i });
                          }}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const m = /^block:(\d+)$/.exec(String(e.dataTransfer.getData('text/plain') || ''));
                            const from = m ? Number(m[1]) : drag?.kind === 'block' ? drag.index : null;
                            if (from != null) reorderBlocks(from, i);
                            setDrag(null);
                          }}
                          onDragEnd={() => setDrag(null)}
                          className={`rounded-md border px-1 py-1 ${
                            drag?.kind === 'block' && drag.index === i ? 'border-[#EE6330] opacity-60' : 'border-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-1">
                            <GripVertical className="w-3 h-3 shrink-0 cursor-grab text-slate-300" />
                            <span className="text-[9px] font-bold uppercase text-slate-400">{blockPlain(b.kind)[0]}</span>
                            <span
                              role="button"
                              title="Jump to this section on the page"
                              onClick={() => {
                                const el = document.querySelector(`[data-edit-block="${i}"]`);
                                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }}
                              className="flex-1 cursor-pointer truncate text-[10px] text-slate-700 hover:text-[#c2461c]"
                            >
                              {b.title || b.body || (Array.isArray(b.items) && b.items[0]) || `${blockPlain(b.kind)[0]}`}
                            </span>
                            <button type="button" title="Move up" disabled={i === 0} onClick={() => reorderBlocks(i, i - 1)} className="px-0.5 text-slate-500 disabled:opacity-30"><ArrowUp className="w-3 h-3" /></button>
                            <button type="button" title="Move down" disabled={i >= added.length - 1} onClick={() => reorderBlocks(i, i + 1)} className="px-0.5 text-slate-500 disabled:opacity-30"><ArrowDown className="w-3 h-3" /></button>
                            <button type="button" title="Font &amp; colour" onClick={() => setStyleOpen(styleOpen === i ? null : i)} className={`px-0.5 ${styleOpen === i ? 'text-[#EE6330]' : 'text-slate-500'}`}><SlidersHorizontal className="w-3 h-3" /></button>
                            <button type="button" title="Remove section" onClick={() => removeBlock(i)} className="px-0.5 text-slate-400 hover:text-red-600"><Trash2 className="w-3 h-3" /></button>
                          </div>
                          {/* Position: which theme section this block sits above. */}
                          <div className="mt-1 flex items-center gap-1">
                            <span className="shrink-0 text-[9px] text-slate-400">Shows above</span>
                            <select
                              value={String(b.before || '')}
                              onChange={(e) => moveBlockTo(i, e.target.value)}
                              title="Where this section appears on the page"
                              className="min-w-0 flex-1 rounded border border-slate-200 px-1 py-0.5 text-[9px] text-slate-600"
                            >
                              {placements.map((p) => (
                                <option key={p.id || 'end'} value={p.id}>{p.label || p.id}</option>
                              ))}
                              <option value="">Footer (end of page)</option>
                            </select>
                          </div>
                          {/* Per-section style: curated tokens only, so the theme stays coherent. */}
                          {styleOpen === i && (
                          <div className="mt-1 flex items-center gap-1">
                            <select
                              value={b.font || 'inherit'}
                              onChange={(e) => saveBlockStyle(i, { font: e.target.value })}
                              title="Section font"
                              className="min-w-0 flex-1 rounded border border-slate-200 px-1 py-0.5 text-[9px] text-slate-600"
                            >
                              {SECTION_FONT_TOKENS.map((f) => (
                                <option key={f.id} value={f.id}>{f.label}</option>
                              ))}
                            </select>
                            <select
                              value={b.color || 'inherit'}
                              onChange={(e) => saveBlockStyle(i, { color: e.target.value })}
                              title="Section text colour"
                              className="min-w-0 flex-1 rounded border border-slate-200 px-1 py-0.5 text-[9px] text-slate-600"
                            >
                              {SECTION_COLOR_TOKENS.map((c) => (
                                <option key={c.id} value={c.id}>{c.label}</option>
                              ))}
                            </select>
                          </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
              )}

              {/* REMOVED — every element this client deleted, with a Restore.
                  Lives here because the element itself is gone: this list is the
                  only place left to click, and it survives a page refresh. */}
              {removedItems.length > 0 && (
                <section className="overflow-hidden rounded-xl border border-amber-200">
                  <button
                    type="button"
                    onClick={() => setRemovedOpen((v) => !v)}
                    className="flex w-full items-center justify-between gap-1 bg-amber-50 px-2.5 py-1.5 text-left"
                  >
                    <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-[#B45309]">
                      <RotateCcw className="w-3 h-3" /> Removed ({removedItems.length})
                    </span>
                    {removedOpen ? (
                      <ChevronUp className="w-3 h-3 text-amber-700" />
                    ) : (
                      <ChevronDown className="w-3 h-3 text-amber-700" />
                    )}
                  </button>
                  {removedOpen && (
                    <div className="space-y-1 p-2">
                      {sitePages.length > 1 && (
                        <div className="flex gap-1">
                          {[
                            { id: 'page', label: 'This page' },
                            { id: 'all', label: 'All pages' },
                          ].map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setRemovedFilter(f.id)}
                              className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold transition ${
                                removedFilter === f.id
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      )}
                      {removedList.length === 0 ? (
                        <p className="px-0.5 py-1 text-[9px] text-slate-400">
                          Nothing removed on this page — switch to All pages to see the rest.
                        </p>
                      ) : (
                        <ul className="space-y-1">
                          {removedList.map((entry, i) => {
                            const info = describeRemoval(entry);
                            return (
                              <li
                                key={entry.id || `${entry.kind}-${entry.path}-${entry.index}-${i}`}
                                className="flex items-center gap-1 rounded-md border border-slate-100 px-1.5 py-1"
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[10px] font-semibold text-slate-700">
                                    {info.label}
                                  </span>
                                  <span className="block truncate text-[9px] text-slate-400">
                                    {[info.section, info.when].filter(Boolean).join(' • ')}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => restoreRemoved(entry)}
                                  title="Bring this back where it was"
                                  className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 hover:bg-emerald-100"
                                >
                                  Restore
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {removedList.length > 1 && (
                        <button
                          type="button"
                          onClick={restoreAllRemoved}
                          className="w-full rounded-md border border-amber-300 bg-white px-2 py-1 text-[9px] font-bold text-[#B45309] hover:bg-amber-50"
                        >
                          Restore all {removedFilter === 'all' ? 'on every page' : 'on this page'}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}
            </div>
          ) : tab === 'theme' ? (
            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {/* 1. BRAND COLOUR — one row of named presets + one custom picker. */}
              <section className="overflow-hidden rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-2.5 py-1.5">
                  <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
                    <Palette className="w-3 h-3" /> Brand colour
                  </p>
                  <button
                    type="button"
                    onClick={() => saveBrand('')}
                    title="Reset to theme colour"
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
                <div className="p-2">
                  <div className="grid grid-cols-4 gap-1">
                    {Object.entries(PRESET_THEME_HEX).map(([key, hex]) => {
                      const active = siteStyle.brandColor === hex;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => saveBrand(hex)}
                          className={`flex flex-col items-center gap-1 rounded-lg border p-1 ${
                            active ? 'border-slate-900 bg-slate-50' : 'border-slate-200 hover:border-slate-400'
                          }`}
                        >
                          <span className="h-5 w-full rounded" style={{ backgroundColor: hex }} />
                          <span className="text-[8px] font-bold capitalize text-slate-600">{key}</span>
                        </button>
                      );
                    })}
                  </div>
                  <label className="mt-1.5 flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-1.5 py-1">
                    <ColorInput
                      value={siteStyle.brandColor || '#0f5132'}
                      onCommit={saveBrand}
                      title="Brand colour"
                      className="h-5 w-6 cursor-pointer rounded border border-slate-200 bg-white p-0"
                    />
                    <span className="text-[9px] font-bold text-slate-600">
                      {siteStyle.brandColor ? `Custom ${siteStyle.brandColor}` : 'Custom colour'}
                    </span>
                  </label>
                </div>
              </section>

              {/* 2. TYPOGRAPHY — one font + one weight. No duplicate scope controls. */}
              <section className="overflow-hidden rounded-xl border border-slate-200">
                <div className="border-b border-slate-100 bg-slate-50 px-2.5 py-1.5">
                  <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
                    <Type className="w-3 h-3" /> Typography
                  </p>
                </div>
                <div className="space-y-1.5 p-2">
                  <select
                    value={siteStyle.font.family || 'default'}
                    onChange={(e) => saveFont({ family: e.target.value })}
                    className="w-full rounded-md border border-slate-200 px-2 py-1 text-[11px] focus:border-[#EE6330] focus:outline-none"
                  >
                    {FONT_CATALOG.map((f) => (
                      <option key={f.id} value={f.id}>{f.label}</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-4 gap-1">
                    {FONT_WEIGHTS.map((w) => {
                      const active = (siteStyle.font.weight || 'regular') === w.id;
                      const familyPicked = !!siteStyle.font.family && siteStyle.font.family !== 'default';
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => saveFont(familyPicked ? { weight: w.id } : { family: 'inter', weight: w.id })}
                          className={`rounded-md border py-1 text-[9px] font-bold ${
                            active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          {w.id === 'regular' ? 'Reg' : w.id === 'semibold' ? 'Semi' : w.id === 'medium' ? 'Med' : 'Bold'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* 3. SECTION STYLE — restyle any single section without touching the rest. */}
              <section className="overflow-hidden rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-2.5 py-1.5">
                  <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
                    <Layers className="w-3 h-3" /> Section style
                  </p>
                  <span className="rounded-full bg-slate-200 px-1.5 text-[9px] font-bold text-slate-600">{placements.length}</span>
                </div>
                <div className="space-y-1 p-1.5">
                  {placements.length === 0 && (
                    <p className="px-0.5 py-1 text-[9px] text-slate-500">Sections appear here once the page loads.</p>
                  )}
                  {placements.map((p) => {
                    const skin = (siteStyle.sectionStyle || {})[p.id] || { tone: 'inherit', font: 'inherit' };
                    const custom =
                      skin.tone !== 'inherit' || skin.font !== 'inherit' || Boolean(skin.bg) || Boolean(skin.ink);
                    return (
                      <div key={p.id} className={`rounded-md border px-1.5 py-1 ${custom ? 'border-slate-300 bg-slate-50' : 'border-slate-200'}`}>
                        <div className="flex items-center gap-1">
                          <span className="min-w-0 flex-1 truncate text-[10px] font-bold text-slate-700">{p.label || p.id}</span>
                          {custom && (
                            <button
                              type="button"
                              title="Reset this section"
                              onClick={() => saveSectionSkin(p.id, { tone: 'inherit', font: 'inherit', bg: '', ink: '' })}
                              className="text-slate-400 hover:text-slate-700"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="mt-1 grid grid-cols-2 gap-1">
                          <select
                            value={skin.tone || 'inherit'}
                            onChange={(e) => saveSectionSkin(p.id, { tone: e.target.value })}
                            title="Section background"
                            className="min-w-0 rounded border border-slate-200 px-1 py-0.5 text-[9px] text-slate-600"
                          >
                            <option value="inherit">Theme background</option>
                            <option value="tint">Soft tint</option>
                            <option value="dark">Dark band</option>
                            <option value="bold">Brand band</option>
                          </select>
                          <select
                            value={skin.font || 'inherit'}
                            onChange={(e) => saveSectionSkin(p.id, { font: e.target.value })}
                            title="Section font"
                            className="min-w-0 rounded border border-slate-200 px-1 py-0.5 text-[9px] text-slate-600"
                          >
                            <option value="inherit">Theme font</option>
                            <option value="serif">Serif</option>
                            <option value="mono">Mono</option>
                          </select>
                        </div>
                        {/* Custom hexes: this section's own background + text colour. */}
                        <div className="mt-1 grid grid-cols-2 gap-1">
                          <label
                            title="Section background colour"
                            className="flex min-w-0 items-center gap-1 rounded border border-slate-200 px-1 py-0.5"
                          >
                            <ColorInput
                              value={skin.bg || '#ffffff'}
                              onCommit={(hex) => saveSectionSkin(p.id, { bg: hex })}
                              title="Section background colour"
                              className="h-4 w-4 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0"
                            />
                            <span className="min-w-0 truncate text-[9px] text-slate-500">Background</span>
                          </label>
                          <label
                            title="Section text colour"
                            className="flex min-w-0 items-center gap-1 rounded border border-slate-200 px-1 py-0.5"
                          >
                            <ColorInput
                              value={skin.ink || '#0f172a'}
                              onCommit={(hex) => saveSectionSkin(p.id, { ink: hex })}
                              title="Section text colour"
                              className="h-4 w-4 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0"
                            />
                            <span className="min-w-0 truncate text-[9px] text-slate-500">Text</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 3b. BARS — the two shared strips every category theme renders. */}
              <section className="overflow-hidden rounded-xl border border-slate-200">
                <div className="border-b border-slate-100 bg-slate-50 px-2.5 py-1.5">
                  <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
                    <Layers className="w-3 h-3" /> Bars
                  </p>
                </div>
                <div className="space-y-1.5 p-2">
                  {[
                    { id: 'top_bar', section: 'header_bar', label: 'Top utility bar', hint: 'Phone + email strip above the menu' },
                    { id: 'notice_bar', section: 'notice_bar', label: 'Announcement bar', hint: 'The headline strip below it' },
                  ].map((row) => {
                    const skin = (siteStyle.sectionStyle || {})[row.id] || {};
                    const shown = (siteStyle.sections || {})[row.section] !== false;
                    return (
                      <div key={row.id} className="rounded-md border border-slate-200 px-1.5 py-1">
                        <div className="flex items-center gap-1">
                          <span className="min-w-0 flex-1 truncate text-[10px] font-bold text-slate-700">{row.label}</span>
                          <button
                            type="button"
                            title={shown ? 'Hide this bar' : 'Show this bar'}
                            onClick={() => saveSectionShown(row.section, !shown)}
                            className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                              shown ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {shown ? 'Shown' : 'Hidden'}
                          </button>
                        </div>
                        <p className="truncate text-[9px] text-slate-400">{row.hint}</p>
                        <div className="mt-1 grid grid-cols-2 gap-1">
                          <label
                            title={`${row.label} background colour`}
                            className="flex min-w-0 items-center gap-1 rounded border border-slate-200 px-1 py-0.5"
                          >
                            <ColorInput
                              value={skin.bg || (row.id === 'top_bar' ? '#1e3a8a' : '#f59e0b')}
                              onCommit={(hex) => saveSectionSkin(row.id, { bg: hex })}
                              title={`${row.label} background colour`}
                              className="h-4 w-4 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0"
                            />
                            <span className="min-w-0 truncate text-[9px] text-slate-500">Background</span>
                          </label>
                          <label
                            title={`${row.label} text colour`}
                            className="flex min-w-0 items-center gap-1 rounded border border-slate-200 px-1 py-0.5"
                          >
                            <ColorInput
                              value={skin.ink || (row.id === 'top_bar' ? '#ffffff' : '#111111')}
                              onCommit={(hex) => saveSectionSkin(row.id, { ink: hex })}
                              title={`${row.label} text colour`}
                              className="h-4 w-4 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0"
                            />
                            <span className="min-w-0 truncate text-[9px] text-slate-500">Text</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="border-b border-slate-100 px-2 pb-2 pt-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find text on this page…"
                  className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-7 pr-2 text-[11px] text-slate-700 placeholder:text-slate-400 focus:border-[#EE6330] focus:bg-white focus:outline-none"
                />
              </div>
              <p className="mt-1.5 px-0.5 text-[9px] leading-snug text-slate-500">
                Tap any part of your site to edit it. Or pick a section below.
              </p>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {/* NAVBAR MENU — drag rows to reorder, add a link, hide or remove */}
              {menuRows.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-2 py-1.5">
                    <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
                      <Menu className="h-3 w-3" /> Navbar menu
                    </p>
                    <span className="rounded-full bg-slate-200 px-1.5 text-[9px] font-bold text-slate-600">{menuRows.length}</span>
                  </div>
                  <div className="space-y-1 p-1.5">
                    <p className="px-0.5 text-[9px] leading-snug text-slate-500">
                      Drag a row, or use ↑ ↓, to change the menu order — it updates on the site immediately.
                    </p>
                    {menuRows.map((row, i) => (
                      <div
                        key={row.id || i}
                        draggable
                        onDragStart={(e) => {
                          navDragRef.current = i;
                          try {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', `nav:${i}`);
                          } catch {
                            /* some frames block dataTransfer — the ref still works */
                          }
                          setDrag({ kind: 'nav', index: i, over: null });
                        }}
                        onDragEnter={() => {
                          if (navDragRef.current == null) return;
                          setDrag({ kind: 'nav', index: navDragRef.current, over: i });
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          try {
                            e.dataTransfer.dropEffect = 'move';
                          } catch {
                            /* ignore */
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          let from = navDragRef.current;
                          if (from == null) {
                            const m = /^nav:(\d+)$/.exec(String(e.dataTransfer?.getData('text/plain') || ''));
                            from = m ? Number(m[1]) : null;
                          }
                          navDragRef.current = null;
                          setDrag(null);
                          if (from != null) reorderNav(from, i);
                        }}
                        onDragEnd={() => {
                          navDragRef.current = null;
                          setDrag(null);
                        }}
                        className={`flex items-center gap-1 rounded-md border bg-white px-1 py-1 transition-colors ${
                          drag?.kind === 'nav' && drag.index === i
                            ? 'border-[#EE6330] opacity-50'
                            : drag?.kind === 'nav' && drag.over === i
                              ? 'border-[#EE6330] ring-1 ring-orange-200'
                              : 'border-slate-200'
                        }`}
                      >
                        <GripVertical className="h-3 w-3 shrink-0 cursor-grab text-slate-300" />
                        <span className="w-3 shrink-0 text-[9px] font-bold text-slate-400">{i + 1}</span>
                        <span className={`min-w-0 flex-1 truncate text-[10px] ${row.visible === false ? 'text-slate-400 line-through' : 'text-slate-700'}`}>
                          {row.label || row.id}
                        </span>
                        {/* Vertical ↑ ↓ — one click moves the row by one slot */}
                        <button
                          type="button"
                          title="Move up"
                          aria-label="Move up"
                          disabled={i === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            reorderNav(i, i - 1);
                          }}
                          className="flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Move down"
                          aria-label="Move down"
                          disabled={i >= menuRows.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            reorderNav(i, i + 1);
                          }}
                          className="flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={row.visible === false ? 'Show in menu' : 'Hide from menu'}
                          onClick={() => toggleNavVisible(row.id, row.visible === false)}
                          className="flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          {row.visible === false ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          title={
                            row.visible === false
                              ? 'Restore to the menu'
                              : String(row.id).startsWith('nav_custom_')
                                ? 'Delete this link'
                                : 'Remove from the menu (restorable)'
                          }
                          onClick={() => removeMenuItem(menuRows, row.id)}
                          className="flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  {/* Same place for the whole menu: add, reorder, hide, remove. */}
                  {navAddOpen ? (
                    <div className="space-y-1 border-t border-slate-100 p-1.5">
                      <input
                        autoFocus
                        value={newLink.label}
                        onChange={(e) => setNewLink((v) => ({ ...v, label: e.target.value }))}
                        placeholder="Link name — e.g. Parent portal"
                        className="w-full rounded-md border border-slate-200 px-1.5 py-1 text-[10px] focus:border-[#EE6330] focus:outline-none"
                      />
                      <input
                        value={newLink.href}
                        onChange={(e) => setNewLink((v) => ({ ...v, href: e.target.value }))}
                        placeholder="Web address (optional)"
                        className="w-full rounded-md border border-slate-200 px-1.5 py-1 text-[10px] focus:border-[#EE6330] focus:outline-none"
                      />
                      <p className="px-0.5 text-[9px] leading-snug text-slate-400">
                        Leave the address blank to jump to the contact section.
                      </p>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          disabled={!newLink.label.trim()}
                          onClick={() => {
                            addMenuLink();
                            setNavAddOpen(false);
                          }}
                          className="flex-1 rounded-md bg-[#1D2B4F] px-2 py-1 text-[10px] font-bold text-white disabled:opacity-40"
                        >
                          Add to menu
                        </button>
                        <button
                          type="button"
                          onClick={() => setNavAddOpen(false)}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-500 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setNavAddOpen(true)}
                      className="mt-0 flex w-full items-center justify-center gap-1 border-t border-slate-100 py-1.5 text-[10px] font-bold text-[#c2461c] hover:bg-orange-50"
                    >
                      <Link2 className="h-3 w-3" /> Add a menu link
                    </button>
                  )}
                </div>
              )}
              {/* CARDS & ROWS — every repeatable group on the page, one row each. */}
              {collections.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-2 py-1.5">
                    <p className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-slate-500">
                      <Layers className="h-3 w-3" /> Cards &amp; rows
                    </p>
                    <span className="rounded-full bg-slate-200 px-1.5 text-[9px] font-bold text-slate-600">{collections.length}</span>
                  </div>
                  <div className="space-y-1 p-1.5">
                    <p className="px-0.5 text-[9px] leading-snug text-slate-500">
                      Add, remove or reorder the repeating blocks on this page — or use the + tile on the page itself.
                    </p>
                    {collections.map((col) => {
                      const meta = collectionMeta(col.group);
                      const key = `${col.group}|${col.path}`;
                      const open = openCollection === key;
                      const full = !canAddRow(col.group, col.items);
                      return (
                        <div key={key} className="overflow-hidden rounded-md border border-slate-200">
                          <div className="flex items-center gap-1 px-1.5 py-1">
                            <button
                              type="button"
                              onClick={() => setOpenCollection(open ? '' : key)}
                              title={open ? 'Hide the rows' : `Show every ${meta.one.toLowerCase()}`}
                              className="flex min-w-0 flex-1 items-center gap-1 text-left"
                            >
                              {open ? <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" /> : <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />}
                              <span className="min-w-0 flex-1 truncate text-[10px] font-bold text-slate-800">{col.label}</span>
                              <span className="shrink-0 text-[9px] font-bold text-slate-400">{col.items.length}/{meta.max}</span>
                            </button>
                            <button
                              type="button"
                              title={full ? 'Limit reached' : `Add another ${meta.one.toLowerCase()}`}
                              disabled={full}
                              onClick={() => addCollectionRow(col)}
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#EE6330] text-white hover:bg-[#d9561f] disabled:opacity-30"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          {open && (
                            <div className="space-y-0.5 border-t border-slate-100 p-1">
                              {col.items.length === 0 && (
                                <p className="px-1 py-1 text-[9px] text-slate-400">No rows yet — add the first one.</p>
                              )}
                              {col.items.map((row, i) => (
                                <div key={i} className="flex items-center gap-0.5 rounded px-1 py-0.5 hover:bg-slate-50">
                                  <span className="w-3 shrink-0 text-[9px] font-bold text-slate-400">{i + 1}</span>
                                  <button
                                    type="button"
                                    title="Show this row on the page"
                                    onClick={() => scrollToCollectionItem(col)}
                                    className="min-w-0 flex-1 truncate text-left text-[10px] text-slate-600 hover:text-[#c2461c]"
                                  >
                                    {collectionLabel(col.group, row, i)}
                                  </button>
                                  <button type="button" title="Move up" disabled={i === 0} onClick={() => moveCollectionRow(col, i, -1)} className="px-0.5 text-slate-500 disabled:opacity-30"><ArrowUp className="h-3 w-3" /></button>
                                  <button type="button" title="Move down" disabled={i >= col.items.length - 1} onClick={() => moveCollectionRow(col, i, 1)} className="px-0.5 text-slate-500 disabled:opacity-30"><ArrowDown className="h-3 w-3" /></button>
                                  <button type="button" title="Duplicate this row" disabled={full} onClick={() => duplicateCollectionRow(col, i)} className="px-0.5 text-slate-500 disabled:opacity-30"><Copy className="h-3 w-3" /></button>
                                  <button
                                    type="button"
                                    title={canRemoveRow(col.group, col.items) ? 'Remove (restorable)' : 'This group needs at least one row'}
                                    disabled={!canRemoveRow(col.group, col.items)}
                                    onClick={() => removeCollectionRow(col, i)}
                                    className="px-0.5 text-slate-400 hover:text-red-600 disabled:opacity-30"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {(photoList || galleryTiles.tiles.length > 0 || (galleryTiles.hidden || []).length > 0) && (() => {
                const items = photoList
                  ? photoList.items.map((p, i) => ({ kind: 'photo', i, url: p.url, caption: p.caption }))
                  : galleryTiles.tiles.map((t) => ({ kind: 'tile', i: t.i, url: t.src, caption: t.alt }));
                const hiddenCount = (galleryTiles.hidden || []).length;
                return (
                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="flex items-center gap-1.5 px-1.5 py-1.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500">
                        <Images className="h-3 w-3" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] font-bold text-slate-800">Gallery photos</span>
                        <span className="block truncate text-[9px] text-slate-400">
                          {items.length}/{photoList?.cap || galleryTiles.photoCap || 50} photos
                          {items.length >= (photoList?.cap || galleryTiles.photoCap || 50) ? ' · limit reached' : ' · click + to add'}
                        </span>
                      </span>
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={restoreTiles}
                          title="Bring back the photos removed from this gallery"
                          className="shrink-0 rounded px-1 py-0.5 text-[9px] font-bold text-slate-500 hover:bg-slate-100"
                        >
                          Restore {hiddenCount}
                        </button>
                      )}
                      <label
                        title="Add a photo"
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm ${
                          items.length >= (photoList?.cap || galleryTiles.photoCap || 50)
                            ? 'cursor-not-allowed bg-slate-300'
                            : 'cursor-pointer bg-[#EE6330]'
                        }`}
                      >
                        {photoBusy ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Plus className="h-2.5 w-2.5" />} Add
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            addPhotoFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-4 gap-1 border-t border-slate-100 p-1">
                      {items.map((row) => (
                        <div key={`${row.kind}-${row.i}`} className="group relative overflow-hidden rounded-md border border-slate-200 bg-slate-50">
                          <img src={resolveMediaUrl(row.url)} alt="" className="h-12 w-full object-cover" />
                          <button
                            type="button"
                            title={row.kind === 'photo' ? 'Delete this photo' : 'Remove this photo from the gallery'}
                            onClick={() => (row.kind === 'photo' ? deletePhoto(row.i) : hideTile(row.i, false))}
                            className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-white/90 text-red-500 shadow opacity-0 transition group-hover:opacity-100 hover:bg-red-500 hover:text-white"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                          {row.kind === 'photo' && photoList.items.length > 1 && (
                            <div className="absolute bottom-0.5 left-0.5 flex gap-0.5 opacity-0 transition group-hover:opacity-100">
                              <button
                                type="button"
                                title="Move earlier"
                                onClick={() => movePhoto(row.i, -1)}
                                className="flex h-4 w-4 items-center justify-center rounded-full bg-white/90 text-slate-600 shadow hover:bg-white"
                              >
                                <ChevronRight className="h-2.5 w-2.5 -rotate-90" />
                              </button>
                              <button
                                type="button"
                                title="Move later"
                                onClick={() => movePhoto(row.i, 1)}
                                className="flex h-4 w-4 items-center justify-center rounded-full bg-white/90 text-slate-600 shadow hover:bg-white"
                              >
                                <ChevronRight className="h-2.5 w-2.5 rotate-90" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                      <label
                        title={
                          items.length >= (photoList?.cap || galleryTiles.photoCap || 50)
                            ? 'Photo limit reached — delete one to add another'
                            : 'Add a photo — upload from your device'
                        }
                        className={`flex h-12 flex-col items-center justify-center rounded-md border border-dashed text-slate-400 ${
                          items.length >= (photoList?.cap || galleryTiles.photoCap || 50)
                            ? 'cursor-not-allowed border-slate-200 opacity-50'
                            : 'cursor-pointer border-slate-300 hover:border-[#EE6330] hover:text-[#c2461c]'
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span className="text-[8px] font-bold">Add</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            addPhotoFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                );
              })()}
              {shownGroups.length === 0 && (
                <p className="p-2 text-[11px] text-slate-400">No matching text on this page.</p>
              )}
              {shownGroups.map((g) => {
                const meta = sectionMeta(g.section);
                const open = Boolean(q) || openSection === g.section;
                const busy = aiBusy === g.section;
                const texts = g.items.filter((f) => f.kind !== 'image' && f.kind !== 'icon').length;
                const photos = g.items.length - texts;
                return (
                  <div
                    key={g.section}
                    className={`overflow-hidden rounded-lg border transition ${
                      open ? 'border-[#EE6330]/40 bg-orange-50/30' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 px-1.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => goToSection(g)}
                        title={`Go to ${meta.label} on the site`}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500">
                          <meta.Icon className="h-3 w-3" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[11px] font-bold text-slate-800">{meta.label}</span>
                          <span className="block truncate text-[9px] text-slate-400">
                            {texts ? `${texts} text${texts > 1 ? 's' : ''}` : ''}
                            {texts && photos ? ' · ' : ''}
                            {photos ? `${photos} photo${photos > 1 ? 's' : ''}` : ''}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fillSection(g)}
                        disabled={Boolean(aiBusy) || !texts}
                        title={texts ? `Write every text in ${meta.label} with AI` : 'Nothing for AI to write here'}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-gradient-to-r from-[#EE6330] to-[#f59e0b] px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm disabled:opacity-40"
                      >
                        {busy ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Sparkles className="h-2.5 w-2.5" />}
                        AI fill
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenSection(open && !q ? '' : g.section)}
                        title={open ? 'Hide the elements' : 'Show the elements'}
                        className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      </button>
                    </div>
                    {open && (
                      <div className="border-t border-slate-100 px-1 py-1">
                        {g.items.map((f) => (
                          <button
                            key={f.key}
                            type="button"
                            onClick={() => jumpTo(f)}
                            className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[10px] text-slate-600 hover:bg-white hover:text-[#c2461c]"
                          >
                            {f.kind === 'image' || f.kind === 'icon'
                              ? <ImagePlus className="h-3 w-3 shrink-0 text-slate-400" />
                              : <Pencil className="h-3 w-3 shrink-0 text-slate-400" />}
                            <span className="truncate">{f.label}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          )}
        </div>
      )}

      {/* Inline editor popup */}
      {target && (
        <div
          data-edit-panel="1"
          ref={boxRef}
          className="fixed z-[10001] rounded-xl border border-orange-200 bg-white shadow-2xl p-2.5 overflow-y-auto overscroll-contain"
          style={{ left, top, width, maxHeight: Math.max(200, window.innerHeight - top - 8), fontFamily: 'Inter, system-ui, sans-serif' }}
        >
          <div
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            title="Drag to move this panel"
            className="flex cursor-move select-none touch-none items-center justify-between gap-2 mb-1.5"
          >
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1D2B4F] truncate">
              <GripVertical className="w-3 h-3 shrink-0 text-slate-300" />
              <Pencil className="w-3 h-3 text-[#EE6330]" /> {fieldLabel(key)}
            </span>
            <button type="button" onClick={() => setTarget(null)} className="text-gray-400 hover:text-gray-700">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {(kind === 'image' || kind === 'icon') ? (
            <div className="space-y-1.5">
              {(target.node?.getAttribute('src') || target.node?.querySelector('img')?.getAttribute('src')) ? (
                <img
                  src={target.node?.getAttribute('src') || target.node?.querySelector('img')?.getAttribute('src')}
                  alt=""
                  className="w-full h-24 object-contain bg-gray-50 rounded border border-gray-200"
                />
              ) : (
                <div className="w-full h-16 rounded border border-dashed border-gray-200 flex items-center justify-center text-[10px] text-gray-400 text-center px-2">
                  {kind === 'icon' ? 'Current icon — upload to replace it' : 'No image yet — upload one'}
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <label className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-[#EE6330] text-white text-[10px] font-bold cursor-pointer">
                  <ImagePlus className="w-3 h-3" /> {kind === 'icon' ? 'Upload icon' : key === 'logo_url' ? 'Replace logo' : 'Replace photo'}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => onPickFile(e.target.files?.[0])} />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (galleryTileIndex != null) {
                      // Really remove this photo from the gallery (persisted).
                      setTarget(null);
                      hideTile(galleryTileIndex);
                      return;
                    }
                    commit('');
                  }}
                  title={
                    galleryTileIndex != null
                      ? 'Remove this photo from the gallery'
                      : kind === 'icon'
                        ? 'Back to the built-in icon'
                        : 'Reset to the default stock photo'
                  }
                  className="px-2 py-1.5 rounded-md border border-gray-200 text-[10px] font-semibold text-gray-600 hover:bg-gray-50"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              {galleryTileIndex != null && (
                <button
                  type="button"
                  onClick={() => {
                    setTarget(null);
                    hideTile(galleryTileIndex);
                  }}
                  className="w-full rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-[10px] font-bold text-red-600 hover:bg-red-100"
                >
                  Delete this photo from the gallery
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  // Puts this exact slot back to the design's own image — the
                  // theme row is never modified, only this client's override.
                  postToParent({ action: 'restore-item', key, path: key });
                  setBusy(true);
                  setTimeout(() => {
                    setBusy(false);
                    setTarget(null);
                  }, 1400);
                }}
                title="Bring back the image this theme shipped with"
                className="w-full rounded-md border border-amber-200 bg-orange-50 px-2 py-1.5 text-[10px] font-bold text-[#B45309] hover:bg-orange-100"
              >
                Restore original image from theme
              </button>
              {hint && <p className="text-[9px] text-gray-500">{hint}</p>}
            </div>
          ) : (
            <div className="space-y-1.5">
              {/* Word-style toolbar. With text selected it formats only that
                  selection; with nothing selected it styles the whole field. */}
              <div
                className="flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-1 py-1"
                onMouseDown={() => syncRich()}
              >
                <button
                  type="button"
                  onClick={() => toggleInline('bold', 'b')}
                  title="Bold (Ctrl+B)"
                  className={`h-5 w-5 rounded inline-flex items-center justify-center ${(selActive.b || isBoldText) ? 'bg-[#1D2B4F] text-white' : 'text-slate-600 hover:bg-white'}`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleInline('italic', 'i')}
                  title="Italic (Ctrl+I)"
                  className={`h-5 w-5 rounded inline-flex items-center justify-center ${(selActive.i || isItalicText) ? 'bg-[#1D2B4F] text-white' : 'text-slate-600 hover:bg-white'}`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleUnderline}
                  title="Underline (Ctrl+U)"
                  className={`h-5 w-5 rounded inline-flex items-center justify-center ${selActive.u ? 'bg-[#1D2B4F] text-white' : 'text-slate-600 hover:bg-white'}`}
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
                <span className="mx-0.5 h-4 w-px bg-slate-200" />
                <select
                  value={fieldStyle.size || ''}
                  onChange={(e) => applySize(e.target.value)}
                  title="Font size"
                  className="h-5 w-[48px] rounded border border-slate-200 bg-white px-0.5 text-[9px] font-semibold text-slate-600"
                >
                  <option value="">Auto</option>
                  {[12, 14, 16, 18, 20, 24, 28, 32, 40, 48].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <select
                  value={wordLimitValue}
                  onChange={(e) => applyFieldStyle({ maxw: e.target.value ? Number(e.target.value) : 'off' })}
                  title="Text limit — maximum words for this field (default 20)"
                  className={`h-5 rounded border px-0.5 text-[9px] font-semibold ${overLimit ? 'border-red-300 bg-red-50 text-red-600' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  <option value="">No limit</option>
                  {[10, 20, 30, 50, 80].map((n) => (
                    <option key={n} value={n}>{n} words</option>
                  ))}
                </select>
                <label
                  title="Text colour"
                  className="relative h-5 w-5 rounded inline-flex items-center justify-center cursor-pointer hover:bg-white"
                  style={{ color: fieldStyle.color || '#1d2b4f' }}
                >
                  <span className="text-[11px] font-black leading-none">A</span>
                  <span className="absolute bottom-0.5 left-1 right-1 h-[3px] rounded" style={{ backgroundColor: fieldStyle.color || '#1d2b4f' }} />
                  <ColorInput
                    value={fieldStyle.color || '#1d2b4f'}
                    onCommit={applyColor}
                    title="Text colour"
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                </label>
                {/* Paint bucket — PowerPoint's fill, right here in the toolbar. */}
                <div className="relative">
                  <button
                    type="button"
                    ref={fillBtnRef}
                    onClick={toggleFill}
                    title="Fill colour — this text or the whole section"
                    className={`relative h-5 w-5 rounded inline-flex items-center justify-center hover:bg-white ${
                      fillOpen ? 'bg-[#1D2B4F] text-white' : 'text-slate-600'
                    }`}
                  >
                    <PaintBucket className="w-3.5 h-3.5" />
                    <span
                      className="absolute bottom-0.5 left-1 right-1 h-[3px] rounded"
                      style={{ backgroundColor: currentFill(fillCandidates[Math.min(fillIndex, Math.max(fillCandidates.length - 1, 0))]) || 'transparent' }}
                    />
                  </button>
                  {fillOpen && (
                    <div
                      className="absolute top-7 z-30 rounded-xl border border-orange-200 bg-white p-2 shadow-2xl"
                      style={{ left: fillAnchor.left, width: fillAnchor.width }}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1D2B4F]">
                          <PaintBucket className="h-3 w-3 text-[#EE6330]" /> Fill
                        </span>
                        <button type="button" onClick={() => setFillOpen(false)} className="text-slate-400 hover:text-slate-700">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {/* Two levels, PowerPoint style: the text, or its whole band. */}
                      <div className="mb-1.5 flex flex-wrap gap-1">
                        {fillCandidates.length === 0 && (
                          <span className="text-[9px] text-slate-400">Nothing fillable here.</span>
                        )}
                        {fillCandidates.map((c, i) => (
                          <button
                            key={`${c.kind}-${c.key}`}
                            type="button"
                            onClick={() => setFillIndex(i)}
                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                              Math.min(fillIndex, fillCandidates.length - 1) === i
                                ? 'bg-[#1D2B4F] text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-8 gap-1">
                        {FILL_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            title={hex}
                            onClick={() => applyFill(fillCandidates[Math.min(fillIndex, fillCandidates.length - 1)], hex)}
                            className="aspect-square w-full rounded border border-slate-200 transition hover:scale-110"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <div className="mt-1.5 flex items-center gap-1">
                        <label className="flex min-w-0 flex-1 items-center gap-1 rounded border border-slate-200 px-1 py-0.5">
                          <ColorInput
                            value={currentFill(fillCandidates[Math.min(fillIndex, Math.max(fillCandidates.length - 1, 0))]) || '#ffffff'}
                            onCommit={(hex) => applyFill(fillCandidates[Math.min(fillIndex, fillCandidates.length - 1)], hex)}
                            title="Any fill colour"
                            className="h-5 w-5 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0"
                          />
                          <span className="min-w-0 truncate text-[9px] text-slate-500">Any colour</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => applyFill(fillCandidates[Math.min(fillIndex, fillCandidates.length - 1)], '')}
                          className="rounded border border-slate-200 px-1.5 py-1 text-[9px] font-bold text-slate-600 hover:bg-slate-50"
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <span className="mx-0.5 h-4 w-px bg-slate-200" />
                {[['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]].map(([id, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => applyAlign(id)}
                    title={`Align ${id}`}
                    className={`h-5 w-5 rounded inline-flex items-center justify-center ${fieldStyle.align === id ? 'bg-[#1D2B4F] text-white' : 'text-slate-600 hover:bg-white'}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
                <span className="mx-0.5 h-4 w-px bg-slate-200" />
                <button
                  type="button"
                  onClick={() => setAiOpen((v) => !v)}
                  title="Write or rewrite this text with AI"
                  className={`inline-flex h-5 items-center gap-0.5 rounded px-1 text-[9px] font-bold ${
                    aiOpen
                      ? 'bg-gradient-to-r from-[#EE6330] to-[#f59e0b] text-white'
                      : 'text-[#c2461c] hover:bg-white'
                  }`}
                >
                  {aiBusy === 'field' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  AI
                </button>
                <span className="mx-0.5 h-4 w-px bg-slate-200" />
                <button
                  type="button"
                  onClick={() => undoRedo('undo')}
                  disabled={!history.undo}
                  title="Undo (Ctrl+Z)"
                  className="h-5 w-5 rounded inline-flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30"
                >
                  <Undo2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => undoRedo('redo')}
                  disabled={!history.redo}
                  title="Redo (Ctrl+Shift+Z)"
                  className="h-5 w-5 rounded inline-flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30"
                >
                  <Redo2 className="w-3 h-3" />
                </button>
              </div>

              {/* AI drawer — opened by the short AI button in the toolbar */}
              {aiOpen && (
                <div className="rounded-lg border border-orange-200 bg-orange-50/60 p-1.5 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(aiBusy)}
                      onClick={() => askAi(String(draft || '').trim() ? 'rewrite' : 'generate')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-gradient-to-r from-[#EE6330] to-[#f59e0b] text-white text-[10px] font-bold disabled:opacity-60"
                    >
                      {aiBusy === 'field' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                      {String(draft || '').trim() ? 'Rewrite' : 'Write'}
                    </button>
                    <select
                      value={aiTone}
                      onChange={(e) => setAiTone(e.target.value)}
                      title="Tone"
                      className="ml-auto text-[9px] font-semibold border border-orange-200 rounded px-1 py-0.5 text-[#7c2d12] bg-white"
                    >
                      {AI_TONES.map((tone) => (
                        <option key={tone.id} value={tone.id}>{tone.label}</option>
                      ))}
                    </select>
                  </div>
                  <input
                    value={aiNote}
                    onChange={(e) => setAiNote(e.target.value)}
                    placeholder="Optional instruction — e.g. mention CBSE toppers, under 8 words"
                    className="w-full px-2 py-1 text-[10px] border border-orange-200 rounded-md bg-white focus:outline-none focus:border-[#EE6330]"
                  />
                </div>
              )}

              {/* The editable surface: real inline formatting, Word style */}
              <div
                ref={richRef}
                contentEditable
                suppressContentEditableWarning
                role="textbox"
                aria-label={fieldLabel(key)}
                onInput={syncRich}
                onKeyUp={syncRich}
                onMouseUp={syncRich}
                onPaste={(e) => {
                  e.preventDefault();
                  const text = e.clipboardData?.getData('text/plain') || '';
                  document.execCommand('insertText', false, text);
                  syncRich();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !isLongField(key, kind)) {
                    e.preventDefault();
                    commitRich();
                  }
                }}
                className="w-full whitespace-pre-wrap break-words rounded-md border border-gray-200 bg-white px-2 py-1.5 text-[11px] leading-relaxed text-[#1D2B4F] focus:outline-none focus:border-[#EE6330] focus:ring-2 focus:ring-orange-100"
                style={{ minHeight: isLongField(key, kind) ? 76 : 34, maxHeight: 190, overflowY: 'auto' }}
              />
              <div className="flex items-center justify-between gap-1">
                <p className="text-[9px] leading-tight text-slate-400">
                  Drag this panel by its title bar · select text to bold / italic / resize. Nothing is final until Save.
                </p>
                {wordLimit > 0 && (
                  <span className={`shrink-0 text-[9px] font-bold ${overLimit ? 'text-red-600' : 'text-slate-400'}`}>
                    {draftWords}/{wordLimit} words
                  </span>
                )}
              </div>
            {listTarget && (
              <div className="rounded-md bg-slate-50 border border-slate-200 px-1.5 py-1 space-y-1">
                <div className="flex items-center gap-1">
                  <span className="mr-auto text-[9px] font-bold text-slate-500">
                    {listTarget.list.label} · item {listTarget.index + 1}/{listTarget.list.items.length}
                  </span>
                  <button
                    type="button"
                    title="Move up"
                    disabled={listTarget.index === 0}
                    onClick={() => moveListItem(listTarget.list, listTarget.index, -1)}
                    className="px-1 py-0.5 rounded text-slate-500 hover:bg-white disabled:opacity-30"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Move down"
                    disabled={listTarget.index >= listTarget.list.items.length - 1}
                    onClick={() => moveListItem(listTarget.list, listTarget.index, 1)}
                    className="px-1 py-0.5 rounded text-slate-500 hover:bg-white disabled:opacity-30"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    title="Remove this item"
                    onClick={() => {
                      setTarget(null);
                      removeListItem(listTarget.list, listTarget.index);
                    }}
                    className="px-1 py-0.5 rounded text-slate-500 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <ListItemAdder
                  placeholder="Add another item"
                  onAdd={(text) => {
                    const rows = [...listTarget.list.items];
                    rows.splice(listTarget.index + 1, 0, text);
                    saveKey(listTarget.list.key, rows);
                  }}
                />
              </div>
            )}
            <div className="sticky bottom-0 -mx-2.5 -mb-2.5 mt-1.5 flex items-center justify-end gap-1.5 border-t border-slate-100 bg-white px-2.5 py-1.5">
              {hint && <span className="mr-auto text-[9px] text-[#c2461c]">{hint}</span>}
              <button
                type="button"
                onClick={() => {
                  // Remove the whole element (a stats card, a highlight…) or the
                  // single field. A whole ROW is deleted outright (with an undo
                  // entry) — hiding its index used to blank a different card as
                  // soon as any card was added or removed.
                  const path = targetPath();
                  if (!path) return;
                  const rowTarget = rowTargetFor(path);
                  setTarget(null);
                  // The announcement bar is a real section, not a field: removing
                  // its text switches the whole strip off (restorable as a section).
                  const barId = path === 'theme_controls.texts.notice_bar_text' ? 'notice_bar' : '';
                  if (barId) {
                    markEdit();
                    postToParent({
                      action: 'update',
                      key: 'theme_controls.sections',
                      value: { ...(siteStyle.sections || {}), [barId]: false },
                      removal: {
                        kind: 'section',
                        label: 'Announcement bar',
                        section: 'Bars',
                        path: barId,
                        index: 0,
                        page: sitePage,
                      },
                    });
                    setHint('Bar hidden — bring it back from Removed any time.');
                    return;
                  }
                  if (rowTarget) {
                    const meta = collectionMeta(rowTarget.group);
                    if (!canRemoveRow(rowTarget.group, rowTarget.items)) return;
                    const dropped = rowTarget.items[rowTarget.index];
                    const next = rowTarget.items.filter((_v, i) => i !== rowTarget.index);
                    const nextHidden = shiftHiddenPaths(rowTarget.hidden, rowTarget.path, {
                      type: 'remove',
                      index: rowTarget.index,
                    });
                    markEdit();
                    postToParent({
                      action: 'update',
                      key: rowTarget.path,
                      value: next,
                      // One PUT: the row, its undo entry and the renumbered
                      // hidden paths travel together.
                      hidden:
                        JSON.stringify(nextHidden) !== JSON.stringify(rowTarget.hidden) ? nextHidden : undefined,
                      removal: {
                        kind: 'row',
                        label: collectionLabel(rowTarget.group, dropped, rowTarget.index),
                        section: meta.label,
                        path: rowTarget.path,
                        index: rowTarget.index,
                        payload: dropped ?? null,
                        page: sitePage,
                      },
                    });
                    setHint(`${meta.one} removed — Restore to bring it back.`);
                    return;
                  }
                  postToParent({
                    action: 'hide-item',
                    path: groupPathFor(path),
                    label: fieldLabel(key),
                    section: sectionOf(key),
                    page: sitePage,
                    kind: target?.kind === 'image' || target?.kind === 'icon' ? target.kind : 'element',
                  });
                }}
                title="Remove this element from the page — restorable any time"
                className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-[10px] font-semibold text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-3 h-3" /> Remove
              </button>
              <button
                type="button"
                onClick={() => {
                  postToParent({ action: 'restore-item', key, path: targetPath() });
                  setBusy(true);
                  setTimeout(() => {
                    setBusy(false);
                    setTarget(null);
                  }, 1400);
                }}
                title="Bring back this element exactly as the theme shipped it"
                className="inline-flex items-center gap-1 rounded-md border border-amber-200 px-2 py-1 text-[10px] font-semibold text-[#B45309] hover:bg-orange-50"
              >
                <RotateCcw className="w-3 h-3" /> Original
              </button>
              <button
                type="button"
                onClick={() => {
                  // Reset clears the copy *and* every text style on the field.
                  setRichValue('');
                  saveFieldStyle({});
                  commit('');
                }}
                title="Reset to the theme default"
                className="px-2 py-1 rounded-md border border-gray-200 text-[10px] font-semibold text-gray-500 hover:bg-gray-50"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setTarget(null)}
                className="px-2 py-1 rounded-md border border-gray-200 text-[10px] font-semibold text-gray-600"
              >
                Cancel
              </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => (kind === 'text' ? commitRich() : commit(draft))}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1D2B4F] text-white text-[10px] font-bold disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Pencil className="w-3 h-3" />} Save
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>,
    document.body
  );
}
