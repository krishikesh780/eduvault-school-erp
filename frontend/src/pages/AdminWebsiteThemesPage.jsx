import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Filter,
  Layers,
  Loader2,
  Pencil,
  Percent,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useCatalog } from '../lib/catalog';
import { scanCoverage, computeScore, validateThemeSections } from '../lib/themeSchema';
import { SkeletonCards } from '../components/ui/Loading';
import ThemeLivePreview from '../components/ThemeLivePreview';
import CategoryManagerModal from '../components/CategoryManagerModal';

const LAYOUT_OPTIONS = [
  { id: 'emerald', label: 'Heritage Green', hint: 'Ticker + campus slider + academics showcase' },
  { id: 'crimson', label: 'International Red', hint: 'Hero admission form + lab cards + reviews' },
  { id: 'royal', label: 'Navy Portal', hint: 'Deep navy portal bar + amber showcase' },
  { id: 'indigo', label: 'Prussian Campus', hint: 'Vision grid + circulars + achievers' },
];

// Categories that are not part of the public industry catalog (the platform's
// own SaaS landing page ships as a theme under `saas`).
const EXTRA_CATEGORY_LABELS = { saas: 'SmartWeb Platform' };

const SAMPLE_IMAGES = [
  '/samples/school-emerald.png',
  '/samples/school-crimson.png',
  '/samples/school-royal.png',
  '/samples/school-indigo.png',
];

const EMPTY_FORM = {
  id: null,
  key: '',
  label: '',
  tag: '',
  // Stable public number a client quotes ("theme #37"). Blank = next free one.
  theme_no: null,
  layout: 'emerald',
  category: 'school',
  swatch: '#00703c',
  accent: '#facc15',
  image: '/samples/school-emerald.png',
  description: '',
  design: null,
  content: null,
  is_active: false,
};

// Blueprint contract — mirrors the server (`GET /website/admin/themes/schema`).
// Kept locally as a fallback so the builder still works offline.
const FALLBACK_KIT = {
  sections: [
    { id: 'hero', label: 'Hero', kind: 'text', note: 'Headline, subtitle + 2 CTAs, hero image' },
    { id: 'trust-stats', label: 'Stats', kind: 'text', note: '3–4 proof numbers' },
    { id: 'about', label: 'About & Leadership', kind: 'text', note: 'About copy + leader block' },
    { id: 'programmes', label: 'Programmes / Services', kind: 'list', note: 'Repeatable cards' },
    { id: 'gallery', label: 'Gallery', kind: 'image', note: 'Photo grid — uploadable tiles' },
    { id: 'testimonials', label: 'Reviews', kind: 'list', note: 'Quotes with name + rating' },
    { id: 'faq', label: 'FAQs', kind: 'list', note: 'Question / answer rows' },
    { id: 'admissions', label: 'Enquiry / Admissions', kind: 'form', note: 'Lead form + intro copy' },
    { id: 'contact', label: 'Contact', kind: 'form', note: 'Address, phone, email, map' },
  ],
  tokens: {
    hero_style: ['split', 'full-image', 'gradient', 'minimal'],
    font_pair: ['modern', 'classic', 'editorial', 'geometric'],
    density: ['airy', 'balanced', 'compact'],
    card_style: ['soft', 'sharp', 'glass'],
    nav_style: ['topbar', 'centered', 'minimal'],
  },
  templates: [
    {
      id: 'classic-split',
      label: 'Classic Split',
      hint: 'Photo beside the headline. Safest all-round layout.',
      design: { hero_style: 'split', font_pair: 'modern', density: 'balanced', card_style: 'soft', nav_style: 'topbar', sections: ['hero', 'trust-stats', 'about', 'programmes', 'gallery', 'testimonials', 'faq', 'contact'] },
    },
    {
      id: 'hero-led',
      label: 'Hero Led',
      hint: 'Full-bleed image hero, then proof, then programmes.',
      design: { hero_style: 'full-image', font_pair: 'editorial', density: 'airy', card_style: 'soft', nav_style: 'centered', sections: ['hero', 'about', 'programmes', 'trust-stats', 'gallery', 'testimonials', 'faq', 'contact'] },
    },
    {
      id: 'conversion',
      label: 'Conversion First',
      hint: 'Enquiry form high on the page — lead-gen sites.',
      design: { hero_style: 'gradient', font_pair: 'geometric', density: 'compact', card_style: 'sharp', nav_style: 'topbar', sections: ['hero', 'admissions', 'trust-stats', 'programmes', 'about', 'testimonials', 'faq', 'contact'] },
    },
    {
      id: 'catalogue',
      label: 'Catalogue / Portfolio',
      hint: 'Services and photos lead; copy follows.',
      design: { hero_style: 'minimal', font_pair: 'modern', density: 'balanced', card_style: 'glass', nav_style: 'minimal', sections: ['hero', 'programmes', 'gallery', 'about', 'trust-stats', 'testimonials', 'faq', 'contact'] },
    },
    {
      id: 'trust-first',
      label: 'Trust First',
      hint: 'Reviews and FAQs right after the hero — services & clinics.',
      design: { hero_style: 'split', font_pair: 'classic', density: 'balanced', card_style: 'soft', nav_style: 'topbar', sections: ['hero', 'testimonials', 'trust-stats', 'about', 'programmes', 'faq', 'gallery', 'contact'] },
    },
    {
      id: 'long-story',
      label: 'Long Story',
      hint: 'Full narrative page — every schema section, in order.',
      design: { hero_style: 'full-image', font_pair: 'editorial', density: 'airy', card_style: 'soft', nav_style: 'centered', sections: ['hero', 'trust-stats', 'about', 'programmes', 'gallery', 'testimonials', 'admissions', 'faq', 'contact'] },
    },
  ],
  rules: [
    'design.sections may only use schema section ids, in any order.',
    'Every visible string must be wrapped in ed() / et() / t().',
    "Every <img> must spread edImg('theme_images.<slot>') and read the slot back into src.",
    'Derived values (initials, counters) must carry data-schema-skip.',
    'A theme can only go Live once the runtime scan reports 100% editable.',
  ],
  recommendations: {
    school: { template: 'classic-split', reason: 'Parents scan results → facilities → admission route.' },
    coaching: { template: 'conversion', reason: 'Lead-gen: enquiry form must be within the first scroll.' },
    university: { template: 'hero-led', reason: 'Campus imagery + editorial type sell prestige.' },
    digital_marketing: { template: 'catalogue', reason: 'Case studies and service grids win agency briefs.' },
    real_estate: { template: 'catalogue', reason: 'Listings and property photos lead.' },
    pharmacy: { template: 'trust-first', reason: 'Genuineness doubts — proof before ordering.' },
    pathology: { template: 'trust-first', reason: '"Can I trust this report?" — reviews + FAQs answer it.' },
    tax: { template: 'trust-first', reason: 'Credentials and client quotes beat decoration.' },
    gym: { template: 'hero-led', reason: 'Bold transformation imagery drives trial sign-ups.' },
    hospital: { template: 'trust-first', reason: 'Specialities and doctor credibility come first.' },
  },
};

function layoutLabel(id) {
  return LAYOUT_OPTIONS.find((l) => l.id === id)?.label || id || 'Emerald';
}

// Theme-name suggestions so a creator never faces an empty Name field. The
// suggestion is derived from the industry + palette and is guaranteed not to
// collide with an existing theme label.
const NAME_STYLES = [
  'Modern', 'Heritage', 'Signature', 'Prime', 'Elevate', 'Aurora', 'Nova', 'Bold', 'Lumen', 'Craft',
];

// Per-category AI brief examples — the wizard must never show a school example
// while the user picked Gym/Hospital/Pharmacy.
const CATEGORY_BRIEF = {
  school: {
    brand: 'e.g. Greenwood International School',
    notes: 'CBSE school in Jaipur, focus on science labs, sports and boarding',
    tip: 'Parents want results, facilities and the admission route.',
  },
  coaching: {
    brand: 'e.g. Aakash Prime Academy',
    notes: 'NEET/JEE coaching in Pune, small batches, 12 years of results',
    tip: 'Lead with results and the enquiry form.',
  },
  university: {
    brand: 'e.g. Northfield University',
    notes: 'Private university in Delhi NCR, B.Tech + MBA, 94% placements',
    tip: 'Campus imagery and accreditation build trust.',
  },
  digital_marketing: {
    brand: 'e.g. Pixelforge Digital',
    notes: 'Performance marketing agency, D2C and SaaS clients, 240+ campaigns',
    tip: 'Case studies and service grids win the brief.',
  },
  real_estate: {
    brand: 'e.g. Meridian Estates',
    notes: 'Premium apartments in Gurugram, RERA approved, 3 ongoing projects',
    tip: 'Listings and photos lead; forms follow.',
  },
  pharmacy: {
    brand: 'e.g. Carewell Pharmacy',
    notes: 'Neighbourhood pharmacy with 30-min home delivery and genuine stock',
    tip: 'Genuineness and delivery promise first.',
  },
  pathology: {
    brand: 'e.g. AccuLab Diagnostics',
    notes: 'NABL lab in Indore, home sample collection, reports in 12 hours',
    tip: 'Accuracy and turnaround time are the whole pitch.',
  },
  tax: {
    brand: 'e.g. LedgerLine Tax & Accounting',
    notes: 'US tax + ITR filing firm for freelancers and small businesses',
    tip: 'Credentials, pricing clarity and reviews.',
  },
  gym: {
    brand: 'e.g. IronCore Strength Club',
    notes: 'Strength gym in Bengaluru, personal training, 6-week transformation',
    tip: 'Bold imagery plus programme cards.',
  },
  hospital: {
    brand: 'e.g. Aarogya Multispeciality Hospital',
    notes: '50-bed multispeciality hospital in Nagpur, 24x7 emergency and ICU',
    tip: 'Specialities and doctor credibility come first.',
  },
  it_consultancy: {
    brand: 'e.g. Northstar Technology Consulting',
    notes: 'Software and cloud consultancy, product engineering, 40+ launches',
    tip: 'Capabilities, case studies and a discovery-call CTA.',
  },
  factory: {
    brand: 'e.g. Shree Balaji Transformers',
    notes: 'MSME works with a product catalogue, certifications and bulk quotes',
    tip: 'Catalogue, inspection proof and a quote form.',
  },
  local_service: {
    brand: 'e.g. Roopkala Beauty Salon',
    notes: 'Salon or local service with a rate card, gallery and booking slots',
    tip: 'Rates, recent work and how to book.',
  },
  pg: {
    brand: 'e.g. Saket Girls PG',
    notes: 'Girls or co-living PG with room types, rent, amenities and visit booking',
    tip: 'Rooms, rent and a visit form come first.',
  },
  food: {
    brand: 'e.g. Annapurna Home Tiffin',
    notes: 'Home tiffin kitchen with a weekly menu, meal plans and delivery areas',
    tip: 'Menu, plans and a delivery-area form.',
  },
  professional: {
    brand: 'e.g. Prime Construction & Glass Works',
    notes: 'Trade practice with packages, project photos and a free consultation',
    tip: 'Packages, portfolio and a consultation CTA.',
  },
  local: {
    brand: 'e.g. Sharma Hair Studio',
    notes: 'Neighbourhood studio with walk-in service, home visits and packages',
    tip: 'Services, prices and how to book in one scroll.',
  },
};

const DEFAULT_BRIEF = {
  brand: 'e.g. Your brand name',
  notes: 'What you do, where you are, and what makes you different',
  tip: 'A complete, safe page works for any business.',
};

function categoryBrief(category) {
  const key = String(category || '').toLowerCase();
  return CATEGORY_BRIEF[key] || {
    ...DEFAULT_BRIEF,
    brand: `e.g. Your ${key.replace(/[_-]+/g, ' ') || 'brand'} name`,
  };
}

const CATEGORY_NOUN = {
  school: 'School',
  coaching: 'Academy',
  university: 'Campus',
  digital_marketing: 'Studio',
  real_estate: 'Estates',
  pharmacy: 'Pharmacy',
  pathology: 'Labs',
  tax: 'Ledger',
  gym: 'Fitness',
  hospital: 'Care',
  it_consultancy: 'Tech',
  factory: 'Works',
  local_service: 'Studio',
  pg: 'PG',
  food: 'Kitchen',
  professional: 'Practice',
  local: 'Services',
};

// Blueprint recommendation: what should a visitor of THIS industry see first?
// Purely local, deterministic logic (no AI call, instant, offline-safe), and the
// designer can always override it.
const BLUEPRINT_RECOS = {
  school: {
    template: 'classic-split',
    reason: 'Parents scan results → facilities → admission route. Split hero + stats + programmes covers that order.',
  },
  coaching: {
    template: 'conversion',
    reason: 'Lead-gen vertical: the enquiry form must be reachable within the first scroll.',
  },
  university: {
    template: 'hero-led',
    reason: 'Campus imagery and editorial type sell prestige before anyone reads a paragraph.',
  },
  digital_marketing: {
    template: 'catalogue',
    reason: 'Agencies win on case studies and service grids, not on long intros.',
  },
  real_estate: {
    template: 'catalogue',
    reason: 'Listings and property photos lead; brochures and forms follow.',
  },
  pharmacy: {
    template: 'trust-first',
    reason: 'Genuineness doubts dominate — licence/review proof must come before ordering.',
  },
  pathology: {
    template: 'trust-first',
    reason: 'The real question is "can I trust this report?" — reviews + FAQs answer it.',
  },
  tax: {
    template: 'trust-first',
    reason: 'Credentials and client quotes outperform decorative hero art.',
  },
  gym: {
    template: 'hero-led',
    reason: 'Bold transformation imagery plus programme cards drive trial sign-ups.',
  },
  hospital: {
    template: 'trust-first',
    reason: 'Specialities and doctor credibility come before appointment forms.',
  },
  it_consultancy: {
    template: 'catalogue',
    reason: 'Firms win on capabilities and case studies — a service grid beats a long intro.',
  },
  factory: {
    template: 'catalogue',
    reason: 'Buyers scan the catalogue, certifications and a bulk-quote form first.',
  },
  local_service: {
    template: 'conversion',
    reason: 'Rates, a gallery and a booking slot are the whole funnel.',
  },
  pg: {
    template: 'conversion',
    reason: 'Rooms, rent and a visit form are the whole funnel.',
  },
  food: {
    template: 'conversion',
    reason: 'The weekly menu, meal plans and a delivery form are the whole funnel.',
  },
  professional: {
    template: 'catalogue',
    reason: 'Packages and project photos lead; the consultation form follows.',
  },
  local: {
    template: 'conversion',
    reason: 'One clear service list, prices and a booking form is the whole funnel.',
  },
};

const DEFAULT_RECO = {
  template: 'classic-split',
  reason: 'Complete, safe page: hero, proof, services, reviews, contact — works for any vertical.',
};

function recommendBlueprint(category, table) {
  const key = String(category || '').toLowerCase();
  const hit = (table && table[key]) || BLUEPRINT_RECOS[key];
  if (hit) return { ...hit, known: true };
  return { ...DEFAULT_RECO, known: false };
}

function slugCategory(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'school';
}

// ---------------------------------------------------------------------------
// Colour engine for the Identity step: validated hex input, curated palettes,
// a readable auto-accent, and a contrast hint so nobody ships unreadable hero.
// ---------------------------------------------------------------------------
const PALETTES = [
  { id: 'emerald', label: 'Emerald', primary: '#00703c', accent: '#facc15' },
  { id: 'crimson', label: 'Crimson', primary: '#881337', accent: '#f59e0b' },
  { id: 'royal', label: 'Royal Navy', primary: '#1e3a8a', accent: '#fbbf24' },
  { id: 'indigo', label: 'Indigo', primary: '#312e81', accent: '#22d3ee' },
  { id: 'teal', label: 'Teal', primary: '#0f766e', accent: '#fb923c' },
  { id: 'slate', label: 'Slate', primary: '#0f172a', accent: '#38bdf8' },
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function isHex(value) {
  return HEX_RE.test(String(value || '').trim());
}

// Accepts "00703c", "#00703C", "#0a0" → normalized "#00703c" (or null).
function normalizeHex(raw) {
  let v = String(raw || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(v)) v = v.split('').map((c) => c + c).join('');
  if (/^[0-9a-fA-F]{6}$/.test(v)) return `#${v.toLowerCase()}`;
  return null;
}

function hexToRgb(hex) {
  const v = isHex(hex) ? hex.replace('#', '') : '000000';
  return {
    r: parseInt(v.slice(0, 2), 16),
    g: parseInt(v.slice(2, 4), 16),
    b: parseInt(v.slice(4, 6), 16),
  };
}

function rgbToHsl({ r, g, b }) {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6;
    else if (max === gg) h = ((bb - rr) / d + 2) / 6;
    else h = ((rr - gg) / d + 4) / 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

// Warm/cool contrast per hue bucket — always a readable pairing, never two
// near-identical tones.
function suggestAccent(primary) {
  const { h } = rgbToHsl(hexToRgb(primary));
  if (h < 40) return '#0ea5e9';
  if (h < 70) return '#1e3a8a';
  if (h < 165) return '#f59e0b';
  if (h < 215) return '#f97316';
  if (h < 300) return '#fbbf24';
  return '#facc15';
}

// Relative luminance → which ink is readable on top of this colour.
function readableInk(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.45 ? '#0f172a' : '#ffffff';
}

function themeNameIdeas({ category = 'school', layout = 'emerald', startIndex = 1, taken = [] }) {
  const key = String(category || '').toLowerCase();
  // A custom category ("dance_academy") still yields a readable noun.
  const noun =
    CATEGORY_NOUN[key] ||
    key.split(/[_\-\s]+/).filter(Boolean).slice(-1)[0]?.replace(/^./, (c) => c.toUpperCase()) ||
    'Theme';
  const palette = layoutLabel(layout);
  const used = new Set(taken.map((t) => String(t).toLowerCase()));
  const out = [];
  for (const style of NAME_STYLES) {
    const candidate = `Theme ${startIndex} · ${style} ${noun}`;
    if (!used.has(candidate.toLowerCase())) out.push(candidate);
  }
  out.push(`Theme ${startIndex} · ${palette}`);
  return out;
}

const WIZARD_STEPS = ['setup', 'blueprint', 'identity', 'structure', 'check'];

const WIZARD_LABELS = {
  setup: { n: 1, title: 'Category, Name & AI', hint: 'What are we building?' },
  blueprint: { n: 2, title: 'Blueprint', hint: 'Section layout' },
  identity: { n: 3, title: 'Identity & Colours', hint: 'Brand look' },
  structure: { n: 4, title: 'Review', hint: 'Schema summary' },
  check: { n: 5, title: 'Check visual editor', hint: '100% editable gate' },
};

// Wizard stepper: labels + one-line purpose, so a non-technical user always knows
// where they are and what the step is for.
const STEP_META = [
  { id: 'setup', label: 'Category & Name', hint: 'What are you building?' },
  { id: 'blueprint', label: 'Blueprint', hint: 'Page structure' },
  { id: 'identity', label: 'Identity & Colours', hint: 'Look & palette' },
  { id: 'structure', label: 'Review & Schema', hint: 'Verify, then publish' },
];

// Per-industry AI brief: placeholders and one-click idea chips change with the
// selected category, so nobody sees a school example while building a gym theme.
const AI_BRIEF_BY_CATEGORY = {
  school: {
    brand: 'e.g. Greenwood International School',
    notes: 'e.g. CBSE school in Jaipur, focus on science labs and boarding',
    chips: ['CBSE school in Jaipur', 'Cambridge curriculum, 3-acre campus', 'Strong board results + sports'],
  },
  coaching: {
    brand: 'e.g. Aakash Prime Academy',
    notes: 'e.g. NEET/JEE coaching in Pune, small batches, 14 years of results',
    chips: ['NEET coaching in Pune', 'JEE droppers batch', 'CUET + board combined'],
  },
  university: {
    brand: 'e.g. Northfield University',
    notes: 'e.g. Private university in Greater Noida, 92% placement, research labs',
    chips: ['92% placement record', 'Research-led, NAAC A+', 'International exchange programmes'],
  },
  digital_marketing: {
    brand: 'e.g. Pixelforge Digital',
    notes: 'e.g. Performance marketing agency for D2C brands, 240+ campaigns',
    chips: ['D2C growth agency', 'SEO + paid media', 'Case-study led, ROI focus'],
  },
  real_estate: {
    brand: 'e.g. Meridian Estates',
    notes: 'e.g. RERA-registered builder in Gurugram, 2/3 BHK ready-to-move',
    chips: ['Ready-to-move 2/3 BHK', 'RERA-registered projects', 'Luxury villas, site visits'],
  },
  pharmacy: {
    brand: 'e.g. Carewell Pharmacy',
    notes: 'e.g. 24x7 pharmacy with genuine medicines and 2-hour home delivery',
    chips: ['24x7 home delivery', 'Genuine medicines guarantee', 'Monthly refill reminders'],
  },
  pathology: {
    brand: 'e.g. AccuLab Diagnostics',
    notes: 'e.g. NABL-accredited lab, home sample collection, reports in 12 hours',
    chips: ['NABL-accredited lab', 'Home sample collection', 'Reports in 12 hours'],
  },
  tax: {
    brand: 'e.g. LedgerLine Tax & Accounting',
    notes: 'e.g. CA firm for US ITR and Indian GST, bookkeeping for SMEs',
    chips: ['US ITR filing', 'GST + bookkeeping', 'Startup compliance packages'],
  },
  gym: {
    brand: 'e.g. IronCore Strength Club',
    notes: 'e.g. Strength gym in Bengaluru, personal training, 6am–11pm',
    chips: ['Strength & conditioning gym', 'Personal training packages', 'Group classes + nutrition'],
  },
  hospital: {
    brand: 'e.g. Aarogya Multispeciality Hospital',
    notes: 'e.g. 120-bed multispeciality hospital, 24x7 emergency, 30+ doctors',
    chips: ['24x7 emergency care', '30+ specialists', 'Insurance & cashless'],
  },
  it_consultancy: {
    brand: 'e.g. Northstar Technology Consulting',
    notes: 'e.g. Software and cloud consultancy, product engineering for growing teams',
    chips: ['Cloud & DevOps consulting', 'Product engineering partner', 'Fixed-scope discovery sprints'],
  },
  factory: {
    brand: 'e.g. Shree Balaji Transformers',
    notes: 'e.g. Transformer and panel works with catalogue, ISO process and bulk quotes',
    chips: ['Product catalogue', 'ISO process', 'Bulk quotes on WhatsApp'],
  },
  local_service: {
    brand: 'e.g. Roopkala Beauty Salon',
    notes: 'e.g. Salon or local service with published rates and appointment slots',
    chips: ['Published rate card', 'Date and time slots', 'Gallery of recent work'],
  },
  pg: {
    brand: 'e.g. Saket Girls PG',
    notes: 'e.g. Girls PG in Saket with sharing rooms, meals and a resident warden',
    chips: ['Listed monthly rent', 'Room visit booking', 'Meals and Wi-Fi included'],
  },
  food: {
    brand: 'e.g. Annapurna Home Tiffin',
    notes: 'e.g. Pure veg tiffin kitchen in Noida with weekly menus and sector delivery',
    chips: ['Pure veg kitchen', 'Weekly lunch and dinner', 'Meal plans by sector'],
  },
  professional: {
    brand: 'e.g. Prime Construction & Glass Works',
    notes: 'e.g. Construction and glass practice with packages and a free consultation',
    chips: ['Written packages', 'Project portfolio', 'Free consultation'],
  },
  local: {
    brand: 'e.g. Sharma Hair Studio',
    notes: 'e.g. Neighbourhood studio with walk-in service, home visits and packages',
    chips: ['Walk-in + home service', 'Clear price list', 'Bookings on WhatsApp'],
  },
};

const DEFAULT_AI_BRIEF = {
  brand: 'e.g. Your brand name',
  notes: 'e.g. What you do, where you are, what makes you different',
  chips: ['What you do', 'Where you are', 'Your biggest strength'],
};

function aiBriefFor(category) {
  const key = String(category || '').toLowerCase();
  const hit = AI_BRIEF_BY_CATEGORY[key];
  if (hit) return hit;
  const noun = key.replace(/[_\-]+/g, ' ').trim();
  return {
    brand: 'e.g. Your brand name',
    notes: `e.g. What your ${noun || 'business'} does, where it is, and what makes it different`,
    chips: ['What you do', 'Where you are', 'Your biggest strength'],
  };
}

// Compact page numbers: 1 … 4 5 [6] 7 8 … 200
function pageWindow(totalPages, current, span = 2) {
  const pages = new Set([1, totalPages, current]);
  for (let i = 1; i <= span; i += 1) {
    if (current - i >= 1) pages.add(current - i);
    if (current + i <= totalPages) pages.add(current + i);
  }
  const sorted = [...pages].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push(`gap-${p}`);
    out.push(p);
  });
  return out;
}

function ThemeSwatches({ swatch, accent }) {
  return (
    <div className="flex items-center gap-1">
      <span className="w-4 h-4 rounded-full border border-white shadow-sm" style={{ backgroundColor: swatch }} />
      <span className="w-4 h-4 rounded-full border border-white shadow-sm" style={{ backgroundColor: accent }} />
    </div>
  );
}

export default function AdminWebsiteThemesPage() {
  const navigate = useNavigate();
  const [themes, setThemes] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  // Server-side pagination: the console only ever holds one page of themes, so
  // 10k themes cost the same as 12 (rows and live previews alike).
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [pageSizeInput, setPageSizeInput] = useState('12');
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [serverCounts, setServerCounts] = useState({ total: 0, active: 0, verified: 0, custom: 0, categories: {} });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [modal, setModal] = useState(false);
  // AI brief (merged in from the old AI Theme Studio): one plain-language
  // sentence is enough for a non-technical user to get a complete theme.
  const [brief, setBrief] = useState({ brand: '', notes: '', language: 'English' });
  const [aiBusy, setAiBusy] = useState(false);
  const [aiFilled, setAiFilled] = useState(false);
  const [nameIdeasRemote, setNameIdeasRemote] = useState([]);
  const [nameIdeasCat, setNameIdeasCat] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [auditDone, setAuditDone] = useState(0);
  // Custom-theme starter kit (pre-built schema-compliant layouts).
  const [kit, setKit] = useState(FALLBACK_KIT);
  const [tab, setTab] = useState('setup');
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const { items: catalogItems, refresh: refreshCatalog } = useCatalog();
  const [templateId, setTemplateId] = useState('classic-split');
  const [customCat, setCustomCat] = useState(false);
  const [colourDraft, setColourDraft] = useState({ primary: '#00703c', accent: '#facc15' });
  const [structure, setStructure] = useState('');
  const [structureError, setStructureError] = useState('');
  // Step 5 gate: the theme is rendered in the real visual editor and scanned;
  // "Create now" unlocks only at 100% editable coverage.
  const [check, setCheck] = useState(null); // { score, report, failed[] }
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState('');
  // "Where did my theme go?" — the console remembers the theme just created so
  // it can jump straight to it (custom-only lens, newest first, ringed card).
  const [statusFilter, setStatusFilter] = useState('all');
  // Availability lens: 'all' | 'on' (enabled/live for clients) | 'off' (disabled).
  const [activeFilter, setActiveFilter] = useState('all');
  // Visual-editor schema lens: 'all' | 'full' (100%) | 'below' (<100%).
  const [schemaFilter, setSchemaFilter] = useState('all');
  const [sortMode, setSortMode] = useState('position');
  const [justCreated, setJustCreated] = useState(null);

  const counts = useMemo(
    () => ({
      total: serverCounts.total ?? themes.length,
      active: serverCounts.active ?? themes.filter((t) => t.is_active).length,
      custom: serverCounts.custom ?? themes.filter((t) => !t.is_system).length,
      verified: serverCounts.verified ?? themes.filter((t) => t.schema_status === 'verified').length,
      draft: serverCounts.draft ?? 0,
      attention: serverCounts.attention ?? 0,
      off: Math.max(
        0,
        (serverCounts.total ?? themes.length) - (serverCounts.active ?? themes.filter((t) => t.is_active).length)
      ),
      // Dependent facets: status counts respect the chosen industry (+search),
      // category counts respect the chosen status (+search).
      status: serverCounts.status || null,
      // Enabled/disabled split, scoped by industry + status + search.
      available: serverCounts.available || null,
      // Visual-editor schema coverage split (100% vs below).
      schema: serverCounts.schema || null,
    }),
    [serverCounts, themes]
  );

  // Status dropdown numbers: scoped to the selected industry when the server
  // sent the facet, else the global totals (older payload shape).
  const statusCounts = counts.status || counts;

  // Enabled / disabled numbers for the availability dropdown.
  const availCounts = counts.available || {
    total: counts.total,
    on: counts.active,
    off: Math.max(0, (counts.total || 0) - (counts.active || 0)),
  };

  // Schema coverage numbers for the visual-editor dropdown.
  const schemaCounts = counts.schema || {
    total: counts.total,
    full: counts.verified,
    below: Math.max(0, (counts.total || 0) - (counts.verified || 0)),
    partial: 0,
    unscanned: 0,
  };

  // One business category per theme. Counts come from the server so the pills
  // stay accurate when only one page is on screen.
  const categoryCounts = useMemo(() => {
    const map = { ...(serverCounts.categories || {}) };
    if (!Object.keys(map).length) {
      themes.forEach((t) => {
        const id = String(t.category || 'school').toLowerCase();
        map[id] = (map[id] || 0) + 1;
      });
    }
    return map;
  }, [serverCounts, themes]);

  // Counts shown per industry — scoped by the active status/search filter.
  const categoryCountsScoped = useMemo(() => {
    const scoped = serverCounts.categories_scoped;
    // An empty map is a real answer ("nothing matches"); only fall back when
    // the server did not send the facet at all.
    return scoped && typeof scoped === 'object' ? scoped : categoryCounts;
  }, [serverCounts, categoryCounts]);

  const categoryTotalScoped = useMemo(
    () => Object.values(categoryCountsScoped).reduce((a, b) => a + Number(b || 0), 0),
    [categoryCountsScoped]
  );

  // Any lens other than the defaults — used by the header count and reset pill.
  const filtersActive =
    categoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    activeFilter !== 'all' ||
    schemaFilter !== 'all' ||
    Boolean(query);

  // Status lens labels for the "no match" explainer.
  const STATUS_LABELS = {
    all: 'All themes',
    custom: 'My custom themes',
    attention: 'Custom drafts (needs verify)',
    draft: 'All drafts',
    verified: 'Verified, not live',
    live: 'Live',
  };
  const statusOptionsLabel = (id) => STATUS_LABELS[id] || id;

  function resetFilters() {
    setSearch('');
    applyFilter({ category: 'all', status: 'all', active: 'all', schema: 'all', q: '', sort: 'position' });
  }

  // Option list stays stable (every industry that has themes at all), so a
  // filter never makes its own option disappear.
  const catalogKeys = useMemo(() => new Set(catalogItems.map((c) => c.key)), [catalogItems]);
  const categoryOptions = useMemo(
    () =>
      catalogItems.filter((c) => categoryCounts[c.key])
        .map((c) => ({ id: c.key, label: c.label }))
        .concat(
          Object.keys(categoryCounts)
            .filter((id) => !catalogKeys.has(id))
            .map((id) => ({ id, label: EXTRA_CATEGORY_LABELS[id] || id.replace(/_/g, ' ') }))
        ),
    [categoryCounts, catalogItems, catalogKeys]
  );


  // The server already filtered/paginated; keep the local guard for the
  // no-pagination fallback shape.
  const filteredThemes = useMemo(
    () =>
      categoryFilter === 'all'
        ? themes
        : themes.filter((t) => String(t.category || 'school').toLowerCase() === categoryFilter),
    [themes, categoryFilter]
  );

  async function load(next = {}) {
    const p = next.page ?? page;
    const size = next.pageSize ?? pageSize;
    const cat = next.category ?? categoryFilter;
    const term = next.q ?? query;
    const state = next.status ?? statusFilter;
    const avail = next.active ?? activeFilter;
    const schemaLens = next.schema ?? schemaFilter;
    const order = next.sort ?? sortMode;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), page_size: String(size) });
      if (cat && cat !== 'all') params.set('category', cat);
      if (term) params.set('q', term);
      if (state && state !== 'all') params.set('status', state);
      if (avail && avail !== 'all') params.set('active', avail);
      if (schemaLens && schemaLens !== 'all') params.set('schema', schemaLens);
      if (order && order !== 'position') params.set('sort', order);
      const res = await apiFetch(`/website/admin/themes?${params.toString()}`);
      const rows = Array.isArray(res?.themes) ? res.themes : [];
      setThemes(rows);
      setTotal(Number(res?.total ?? rows.length));
      setTotalPages(Number(res?.total_pages ?? 1));
      if (res?.counts) setServerCounts(res.counts);
    } catch (err) {
      toast.error(err.message || 'Could not load website themes');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load({ page: 1 });
    apiFetch('/website/admin/themes/schema')
      .then((res) => {
        if (res && Array.isArray(res.templates) && res.templates.length) setKit(res);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Category / status / search / page-size changes always restart at page 1.
  function applyFilter({ category, q, size, status, sort, active, schema } = {}) {
    const nextCat = category ?? categoryFilter;
    const nextQ = q ?? query;
    const nextSize = size ?? pageSize;
    const nextStatus = status ?? statusFilter;
    const nextActive = active ?? activeFilter;
    const nextSchema = schema ?? schemaFilter;
    const nextSort = sort ?? sortMode;
    if (category !== undefined) setCategoryFilter(nextCat);
    if (q !== undefined) setQuery(nextQ);
    if (size !== undefined) setPageSize(nextSize);
    if (status !== undefined) setStatusFilter(nextStatus);
    if (active !== undefined) setActiveFilter(nextActive);
    if (schema !== undefined) setSchemaFilter(nextSchema);
    if (sort !== undefined) setSortMode(nextSort);
    setPage(1);
    load({
      page: 1,
      category: nextCat,
      q: nextQ,
      pageSize: nextSize,
      status: nextStatus,
      active: nextActive,
      schema: nextSchema,
      sort: nextSort,
    });
  }

  function gotoPage(nextPage) {
    const p = Math.min(Math.max(1, nextPage), totalPages);
    if (p === page) return;
    setPage(p);
    load({ page: p });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Custom page size: accept any typed number, clamp 1–100, keep the input in
  // sync with what the server actually used.
  function commitPageSize(raw) {
    const n = Math.min(100, Math.max(1, Math.round(Number(raw) || 0)));
    if (!n || Number.isNaN(n)) {
      setPageSizeInput(String(pageSize));
      return;
    }
    setPageSizeInput(String(n));
    if (n === pageSize) return;
    setPageSize(n);
    setPage(1);
    load({ page: 1, pageSize: n });
  }

  // Debounced search — typing filters without spamming the API on every key.
  useEffect(() => {
    const term = search.trim();
    if (term === query) return undefined;
    const id = setTimeout(() => {
      setQuery(term);
      setPage(1);
      load({ page: 1, q: term });
    }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // A new theme starts from a pre-built blueprint, so it is schema-compliant
  // before the designer touches a single field.
  function designFromTemplate(id, swatch, accent) {
    const tpl = (kit.templates || []).find((t) => t.id === id) || (kit.templates || [])[0];
    const d = tpl?.design || FALLBACK_KIT.templates[0].design;
    return {
      ...d,
      sections: [...d.sections],
      colors: { primary: swatch || '#00703c', accent: accent || '#facc15', surface: '#ffffff', ink: '#0f172a' },
    };
  }

  function openCreate() {
    const nextIndex = total + 1;
    const category = 'school';
    const reco = recommendBlueprint(category, kit.recommendations);
    const tplId = (kit.templates || []).some((t) => t.id === reco.template)
      ? reco.template
      : kit.templates?.[0]?.id || 'classic-split';
    setTemplateId(tplId);
    const design = designFromTemplate(tplId);
    const ideas = themeNameIdeas({ category, layout: 'emerald', startIndex: nextIndex, taken: [] });
    setCustomCat(false);
    setColourDraft({ primary: '#00703c', accent: '#facc15' });
    setAiFilled(false);
    setBrief({ brand: '', notes: '', language: 'English' });
    setForm({
      ...EMPTY_FORM,
      category,
      label: ideas[0] || `Theme ${nextIndex}`,
      layout: 'emerald',
      design,
      content: null,
    });
    setStructure(
      JSON.stringify({ design, content: {} }, null, 2)
    );
    setStructureError('');
    setCheck(null);
    setCheckError('');
    setTab('setup');
    setModal(true);
    refreshNames(category);
  }

  // Server-side names are the only source of truth for uniqueness — the console
  // holds a single page, so local de-dupe would happily suggest a duplicate.
  async function refreshNames(category) {
    try {
      const res = await apiFetch(
        `/website/admin/themes/name-suggestion?category=${encodeURIComponent(slugCategory(category))}&count=4`
      );
      const list = Array.isArray(res?.suggestions) ? res.suggestions : [];
      setNameIdeasRemote(list);
      setNameIdeasCat(slugCategory(category));
      if (list.length) setForm((f) => (f.id ? f : { ...f, label: list[0] }));
    } catch {
      setNameIdeasRemote([]);
    }
  }

  // "Generate with AI" — the whole theme (tokens, section order, palette and all
  // copy) comes back already schema-compliant, so a non-technical user can accept
  // it as-is and publish.
  async function generateWithAi({ jump = false } = {}) {
    const category = customCat ? slugCategory(form.category) : form.category || 'school';
    setAiBusy(true);
    try {
      const res = await apiFetch('/website/admin/themes/ai-draft', {
        method: 'POST',
        body: JSON.stringify({
          category,
          brand_name: brief.brand,
          notes: brief.notes,
          language: brief.language || 'English',
          base_layout: '',
        }),
      });
      const draft = res?.draft;
      if (!draft) throw new Error('AI returned an empty draft');
      const design = { ...(draft.design || {}) };
      const swatch = isHex(draft.swatch) ? draft.swatch : design.colors?.primary || form.swatch;
      const accent = isHex(draft.accent) ? draft.accent : design.colors?.accent || form.accent;
      design.colors = { ...(design.colors || {}), primary: swatch, accent };
      const aiContent = draft.content && typeof draft.content === 'object' ? draft.content : null;
      setForm((f) => ({
        ...f,
        label: draft.label || f.label,
        tag: draft.tag || f.tag,
        category: draft.category || category,
        layout: draft.layout || f.layout,
        swatch,
        accent,
        image: draft.image || f.image,
        description: draft.description || f.description,
        design,
        content: aiContent || f.content,
      }));
      setColourDraft({ primary: swatch, accent });
      setTemplateId('');
      setCheck(null);
      setAiFilled(true);
      setStructure(JSON.stringify({ design, content: aiContent || {} }, null, 2));
      setStructureError('');
      setNameIdeasRemote((prev) => (draft.label && !prev.includes(draft.label) ? [draft.label, ...prev] : prev));
      if (res?.source === 'fallback') {
        toast.warning(
          res?.warning
            ? 'AI was unavailable — a schema-ready industry blueprint was used instead.'
            : 'Industry blueprint applied.'
        );
        setAiFilled(false);
      } else {
        toast.success('AI designed the theme — review the colours, then create.');
        setAiFilled(true);
      }
      if (jump) setTab('identity');
    } catch (err) {
      toast.error(err.message || 'AI could not design the theme');
    } finally {
      setAiBusy(false);
    }
  }

  // Step 1 drives everything downstream: category decides the recommended
  // blueprint, which decides the starting section order + tokens.
  function changeCategory(next) {
    const reco = recommendBlueprint(next, kit.recommendations);
    const tplId = (kit.templates || []).some((t) => t.id === reco.template) ? reco.template : templateId;
    setTemplateId(tplId);
    setAiFilled(false);
    setCheck(null);
    setForm((f) => ({ ...f, category: next, design: designFromTemplate(tplId, f.swatch, f.accent) }));
    refreshNames(next);
  }

  function applyTemplate(id) {
    setTemplateId(id);
    setCheck(null);
    setForm((f) => {
      const design = designFromTemplate(id, f.swatch, f.accent);
      return { ...f, design };
    });
  }

  // Server ideas are only valid for the category they were fetched for — showing
  // a stale "…School" list under Gym was the bug.
  const remoteIdeas = nameIdeasCat === slugCategory(form.category) ? nameIdeasRemote : [];

  // One click = a fresh, unique name (server list first, local generator second).
  function rerollName() {
    const pool = remoteIdeas.length
      ? remoteIdeas
      : themeNameIdeas({
          category: form.category,
          layout: form.layout,
          startIndex: total + 1,
          taken: [],
        });
    const idx = pool.indexOf(form.label);
    setForm((f) => ({ ...f, label: pool[(idx + 1) % pool.length] || pool[0] }));
  }

  function toggleSection(sectionId) {
    setCheck(null);
    setForm((f) => {
      const current = Array.isArray(f.design?.sections) ? f.design.sections : [];
      const design = { ...(f.design || designFromTemplate(templateId)) };
      design.sections = current.includes(sectionId)
        ? current.filter((s) => s !== sectionId)
        : [...current, sectionId];
      return { ...f, design };
    });
  }

  function moveSection(index, delta) {
    setCheck(null);
    setForm((f) => {
      const next = [...(f.design?.sections || [])];
      const target = index + delta;
      if (target < 0 || target >= next.length) return f;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...f, design: { ...f.design, sections: next } };
    });
  }

  // Advanced path: a developer pastes / exports the whole design+content spec.
  function applyStructure(raw) {
    setStructure(raw);
    try {
      const parsed = JSON.parse(raw || '{}');
      const design = parsed.design && typeof parsed.design === 'object' ? parsed.design : null;
      if (!design) {
        setStructureError('Missing "design" object.');
        return;
      }
      const check = validateThemeSections(design);
      const content = parsed.content && typeof parsed.content === 'object' ? parsed.content : null;
      setForm((f) => ({ ...f, design, content }));
      setStructureError(check.ok ? '' : `Not in schema: ${check.unknown.join(', ')}`);
    } catch (err) {
      setStructureError(err.message || 'Invalid JSON');
    }
  }

  // The SaaS landing page lives in the theme registry only so its copy can be
  // edited in one place; copying it would create a second unsynced owner.
  const PLATFORM_THEME_KEY = 'smartweb-platform';
  const isPlatformTheme = (theme) => String(theme?.key || '') === PLATFORM_THEME_KEY;

  // The builder IS the theme preview in edit mode: full-screen, same tab, the
  // exact chrome a client gets in Edit Theme (page switcher, undo/redo, save).
  function openBuilder(theme) {
    if (!theme?.key) return;
    navigate(`/theme-preview/${encodeURIComponent(theme.key)}?edit=1`);
  }

  // Clone design + copy into a new Draft, then land straight in its builder so
  // the duplicate can be renamed/redesigned in one flow.
  async function duplicate(theme) {
    if (!theme?.id) return;
    if (isPlatformTheme(theme)) {
      toast.error('The platform landing-page theme cannot be duplicated.');
      return;
    }
    setBusy(`duplicate-${theme.id}`);
    try {
      const res = await apiFetch(`/website/admin/themes/${theme.id}/duplicate`, { method: 'POST' });
      const created = res?.theme || null;
      toast.success(res?.message || `“${theme.label}” duplicated as a draft.`);
      if (created?.key) {
        await load();
        navigate(`/theme-preview/${encodeURIComponent(created.key)}?edit=1`);
      } else {
        await load();
      }
    } catch (err) {
      toast.error(err.message || 'Could not duplicate the theme');
    } finally {
      setBusy('');
    }
  }

  function openEdit(theme) {
    setForm({
      id: theme.id,
      key: theme.key,
      label: theme.label,
      tag: theme.tag || '',
      theme_no: theme.theme_no || null,
      layout: theme.layout || 'emerald',
      category: theme.category || 'school',
      swatch: theme.swatch || '#00703c',
      accent: theme.accent || '#facc15',
      image: theme.image || SAMPLE_IMAGES[0],
      description: theme.description || '',
      design: theme.design && Object.keys(theme.design).length ? theme.design : null,
      content: theme.content && Object.keys(theme.content).length ? theme.content : null,
      is_active: Boolean(theme.is_active),
    });
    setTemplateId('');
    setColourDraft({
      primary: isHex(theme.swatch) ? theme.swatch : '#00703c',
      accent: isHex(theme.accent) ? theme.accent : '#facc15',
    });
    setCustomCat(!catalogItems.some((c) => c.key === String(theme.category || 'school').toLowerCase()));
    setStructure(JSON.stringify({ design: theme.design || {}, content: theme.content || {} }, null, 2));
    setStructureError('');
    setCheck(Number(theme.schema_score) === 100 ? { score: 100, nonEditable: [] } : null);
    setCheckError('');
    setTab('identity');
    setModal(true);
  }

  // Single source of truth for what gets sent to the API — used by the normal
  // save, by step 5's draft persist, and by "Create now".
  function buildPayload(activeOverride) {
    const primaryHex = normalizeHex(form.swatch);
    const accentHex = normalizeHex(form.accent);
    if (!primaryHex || !accentHex || primaryHex === accentHex) return null;
    const design = form.design || designFromTemplate(templateId, primaryHex, accentHex);
    const payload = {
      label: form.label.trim(),
      tag: form.tag.trim(),
      theme_no: form.theme_no ? Number(form.theme_no) : null,
      layout: form.layout,
      category: slugCategory(form.category),
      swatch: primaryHex,
      accent: accentHex,
      image: form.image.trim(),
      description: form.description.trim(),
      is_active: activeOverride === undefined ? Boolean(form.is_active) : Boolean(activeOverride),
      design: { ...design, colors: { ...(design.colors || {}), primary: primaryHex, accent: accentHex } },
    };
    if (form.content && Object.keys(form.content).length) payload.content = form.content;
    if (!form.id) payload.template = templateId || undefined;
    return payload;
  }

  async function save({ requireVerified = false } = {}) {
    if (!form.label.trim()) {
      toast.error('Theme name is required');
      setTab('setup');
      return;
    }
    const payload = buildPayload();
    if (!payload) {
      toast.error('Colours must be 6-digit hex values and must differ');
      setTab('identity');
      return;
    }
    if (requireVerified && Number(check?.score) !== 100) {
      toast.error('Run the visual editor check and reach 100% first.');
      setTab('check');
      return;
    }
    setSaving(true);
    try {
      let res;
      if (form.id) {
        res = await apiFetch(`/website/admin/themes/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        res = await apiFetch('/website/admin/themes', { method: 'POST', body: JSON.stringify(payload) });
      }
      if (Array.isArray(res?.warnings)) res.warnings.forEach((w) => toast.warning(w));
      // Structural rule: a theme may only declare sections the visual editor
      // understands, otherwise its copy can never be clicked-to-edit.
      const sectionCheck = validateThemeSections(payload.design);
      if (!sectionCheck.ok) {
        toast.warning(`Not in the visual-editor schema: ${sectionCheck.unknown.join(', ')} — those sections will not be editable.`);
      }
      setModal(false);
      if (form.id && !justCreated) {
        toast.success('Theme updated');
        await load();
      } else {
        // Land the creator on their own theme: custom-only lens, newest first,
        // with the card ringed so it is impossible to lose.
        const created = res?.theme || null;
        setJustCreated((prev) =>
          created ? { id: created.id, key: created.key, label: created.label } : prev || { label: payload.label }
        );
        setStatusFilter('custom');
        setSortMode('newest');
        setPage(1);
        setQuery('');
        setSearch('');
        setCategoryFilter('all');
        await load({ page: 1, status: 'custom', sort: 'newest', q: '', category: 'all' });
        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
        toast.success(`"${created?.label || payload.label}" created — Verify it, then go Live.`);
      }
    } catch (err) {
      toast.error(err.message || 'Could not save the theme');
    } finally {
      setSaving(false);
    }
  }

  // Step 5 persists the theme as a Draft first: the scan runs against the real
  // `/theme-preview/<key>` render, which is exactly what the visual editor sees.
  async function persistForCheck() {
    const payload = buildPayload(form.id ? Boolean(form.is_active) : false);
    if (!payload) {
      toast.error('Colours must be 6-digit hex values and must differ');
      setTab('identity');
      return null;
    }
    const res = form.id
      ? await apiFetch(`/website/admin/themes/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await apiFetch('/website/admin/themes', { method: 'POST', body: JSON.stringify(payload) });
    const theme = res?.theme;
    if (!theme) throw new Error('Theme could not be prepared for the check.');
    if (!form.id) {
      setForm((f) => ({ ...f, id: theme.id, key: theme.key, label: theme.label }));
      setJustCreated({ id: theme.id, key: theme.key, label: theme.label });
    }
    return theme;
  }

  async function runEditorCheck() {
    setChecking(true);
    setCheckError('');
    setCheck(null);
    try {
      const theme = await persistForCheck();
      if (!theme) return;
      let result = await scanThemeInFrame(theme.key, form.design || {});
      // Fonts/lazy images can paint on a second pass — never fail too early.
      if (!result || result.score < 100) {
        const retry = await scanThemeInFrame(theme.key, form.design || {});
        if (retry && (!result || retry.score > result.score)) result = retry;
      }
      if (!result) {
        setCheckError('Preview did not finish loading. Try the check again.');
        return;
      }
      const { report, score } = result;
      try {
        await apiFetch(`/website/admin/themes/${theme.id}/schema-check`, {
          method: 'PUT',
          body: JSON.stringify({
            score,
            sections: Object.keys(report.sections || {}).reduce((acc, k) => {
              const b = report.sections[k];
              acc[k] = { rendered: b.rendered, editable: b.editable, total: b.total };
              return acc;
            }, {}),
            non_editable: (report.nonEditable || []).map((m) => ({ section: m.section, label: m.label })),
          }),
        });
      } catch {
        /* the score still shows locally; the dashboard re-scan can retry */
      }
      setCheck({ score, nonEditable: report.nonEditable || [] });
      if (score === 100) toast.success('100% editable — “Create now” is unlocked.');
      else toast.warning(`${score}% editable — fix the listed pieces and re-check.`);
      await load();
    } catch (err) {
      setCheckError(err.message || 'The visual editor check failed.');
    } finally {
      setChecking(false);
    }
  }

  async function toggleActive(theme) {
    // Publish gate: below 100% editable, the theme must stay Draft.
    if (!theme.is_active && Number(theme.schema_score || 0) < 100) {
      toast.error('Reach 100% editable to publish (open Verify).');
      return;
    }
    setBusy(`toggle-${theme.id}`);
    try {
      await apiFetch(`/website/admin/themes/${theme.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !theme.is_active }),
      });
      setThemes((prev) => prev.map((t) => (t.id === theme.id ? { ...t, is_active: !t.is_active } : t)));
    } catch (err) {
      toast.error(err.message || 'Could not update the theme');
    } finally {
      setBusy('');
    }
  }

  async function remove(theme) {
    if (!window.confirm(`Delete "${theme.label}"? This cannot be undone.`)) return;
    setBusy(`delete-${theme.id}`);
    try {
      await apiFetch(`/website/admin/themes/${theme.id}`, { method: 'DELETE' });
      toast.success('Theme deleted');
      // Refill the page from the server so totals/pages stay truthful.
      if (themes.length === 1 && page > 1) {
        setPage(page - 1);
        await load({ page: page - 1 });
      } else {
        await load();
      }
    } catch (err) {
      toast.error(err.message || 'Could not delete the theme');
    } finally {
      setBusy('');
    }
  }

  // Reorder one theme by its GLOBAL position. The server swaps neighbours in the
  // full sort order, so moving across a page boundary still does the right thing.
  async function move(theme, direction) {
    const globalIndex = Number(theme.position ?? 0);
    const target = globalIndex + direction;
    if (target < 0 || target >= total) return;
    const next = [...filteredThemes];
    const index = next.findIndex((t) => t.id === theme.id);
    if (index >= 0) {
      const targetIndex = Math.floor(index + direction);
      if (targetIndex >= 0 && targetIndex < next.length) {
        [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
        setThemes(next);
      }
    }
    setBusy('order');
    try {
      await apiFetch('/website/admin/themes/reorder', {
        method: 'POST',
        body: JSON.stringify({ key: theme.key, direction }),
      });
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not save the new order');
      await load();
    } finally {
      setBusy('');
    }
  }

  // Always preview the THEME itself (its own demo copy for that business
  // category). Never borrow another tenant's live site, or a school theme would
  // open a hospital/gym client's content.
  const previewHref = (key) => (key ? `/theme-preview/${encodeURIComponent(key)}` : '');

  // --- Live schema audit -------------------------------------------------
  // Render one theme in a hidden iframe in edit mode, run the SAME runtime
  // scanner the editor uses, and read the real editable-coverage score. This is
  // what makes the dashboard show the true % instead of a stored placeholder.
  function scanThemeInFrame(themeKey, design) {
    return new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:1440px;height:4000px;border:0;opacity:0';
      frame.src = `/theme-preview/${encodeURIComponent(themeKey)}?edit=1&audit=1`;
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        try { frame.remove(); } catch { /* gone */ }
        resolve(value);
      };
      frame.onload = () => {
        const started = Date.now();
        let best = null;
        const tick = () => {
          if (settled) return;
          try {
            const doc = frame.contentDocument;
            const root = doc && doc.querySelector('[data-site-root]');
            if (root && doc.querySelector('[data-edit-key]')) {
              const report = scanCoverage(root, design, frame.contentWindow);
              const score = computeScore(report).score;
              // Keep the best sample: a theme still painting (fonts, lazy
              // images) can scan low on the first pass and settle at 100.
              if (!best || score > best.score) best = { report, score };
              if (score === 100) return finish(best);
            }
          } catch { /* not ready / cross-doc race */ }
          if (Date.now() - started > 12000) return finish(best);
          setTimeout(tick, 250);
        };
        setTimeout(tick, 600);
      };
      setTimeout(() => finish(null), 15000);
      document.body.appendChild(frame);
    });
  }

  // Re-scan every theme and stamp the true score server-side. 100% ⇒ verified;
  // anything less stays Draft and is reported, so the card can never lie.
  async function rescanAll() {
    if (auditing) return;
    setAuditing(true);
    setAuditDone(0);
    const failed = [];
    try {
      for (const theme of themes) {
        let result = await scanThemeInFrame(theme.key, theme.design);
        // One retry: the first pass can catch a freshly painted page mid-way.
        if (!result || result.score < 100) {
          const retry = await scanThemeInFrame(theme.key, theme.design);
          if (retry && (!result || retry.score > result.score)) result = retry;
        }
        if (!result) {
          failed.push({ key: theme.key, score: null });
        } else {
          const { report, score } = result;
          try {
            const res = await apiFetch(`/website/admin/themes/${theme.id}/schema-check`, {
              method: 'PUT',
              body: JSON.stringify({
                score,
                sections: Object.keys(report.sections || {}).reduce((acc, k) => {
                  const b = report.sections[k];
                  acc[k] = { rendered: b.rendered, editable: b.editable, total: b.total };
                  return acc;
                }, {}),
                non_editable: (report.nonEditable || []).map((m) => ({ section: m.section, label: m.label })),
              }),
            });
            const stored = res?.theme || {};
            setThemes((prev) =>
              prev.map((t) =>
                t.id === theme.id
                  ? { ...t, schema_score: score, schema_status: stored.schema_status || (score === 100 ? 'verified' : 'draft') }
                  : t
              )
            );
            if (score < 100) failed.push({ key: theme.key, score });
          } catch {
            failed.push({ key: theme.key, score: null });
          }
        }
        setAuditDone((n) => n + 1);
      }
      if (failed.length) {
        toast.warning(
          `${themes.length - failed.length}/${themes.length} themes are 100% editable. Needs work: ${failed
            .map((f) => f.key)
            .slice(0, 4)
            .join(', ')}${failed.length > 4 ? '…' : ''}`
        );
      } else {
        toast.success(`All ${themes.length} themes verified at 100% editable.`);
      }
      await load();
    } finally {
      setAuditing(false);
      setAuditDone(0);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-100 bg-white px-4 py-3">
        <div>
          <h1 className="text-xl font-black text-[#1D2B4F]">Themes &amp; Templates</h1>
          <p className="text-[11px] text-gray-500">
            {filtersActive ? (
              <>
                <b className="text-[#1D2B4F]">{total}</b> matching · {counts.total} themes ·{' '}
                {counts.active} live · {counts.off} off · {schemaCounts.full} schema 100% · {counts.draft} draft
              </>
            ) : (
              <>
                {counts.total} themes · {counts.active} live · {counts.off} off · {schemaCounts.full} schema 100% ·{' '}
                {counts.draft} draft · {counts.custom} custom
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-orange-200 bg-white text-xs font-semibold text-[#1D2B4F] hover:bg-orange-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setCategoriesOpen(true)}
            title="Manage business verticals: modules, labels and availability"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-orange-200 bg-white text-xs font-semibold text-[#1D2B4F] hover:bg-orange-50"
          >
            <Layers className="w-3.5 h-3.5" /> Categories
          </button>
          <button
            type="button"
            onClick={rescanAll}
            disabled={auditing || loading || !themes.length}
            title="Render the themes on this page in edit mode and store their real editable-coverage score"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
          >
            {auditing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            {auditing ? `Scanning ${auditDone}/${themes.length}` : 'Re-scan page'}
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE6330] text-xs font-bold text-white hover:bg-[#d9561f]"
          >
            <Plus className="w-4 h-4" /> Add New Theme
          </button>
        </div>
      </div>

      {/* One professional toolbar row: industry dropdown · search · page size · range. */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-orange-100 bg-white px-3 py-2">
        {/* Industry-oriented filter (every vertical has one option with its count). */}
        <div className="relative">
          <Filter className="w-3.5 h-3.5 text-[#EE6330] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            value={categoryFilter}
            onChange={(e) => applyFilter({ category: e.target.value })}
            title="Filter themes by industry"
            className="appearance-none pl-8 pr-7 py-1.5 text-[11px] font-bold text-[#1D2B4F] border border-orange-200 rounded-lg bg-[#FFFDF9] hover:bg-orange-50 focus:outline-none focus:border-[#EE6330] cursor-pointer"
          >
            <option value="all">All industries · {categoryTotalScoped}</option>
            {categoryOptions.map((c) => {
              const n = Number(categoryCountsScoped[c.id] || 0);
              return (
                <option key={c.id} value={c.id}>
                  {c.label} · {n}
                </option>
              );
            })}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {/* Status lens: find "the theme I just made" in one click. */}
        <div className="relative">
          <ShieldCheck className="w-3.5 h-3.5 text-[#EE6330] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            value={statusFilter}
            onChange={(e) => applyFilter({ status: e.target.value, sort: e.target.value === 'all' ? 'position' : 'newest' })}
            title="Filter by publish state"
            className="appearance-none pl-8 pr-7 py-1.5 text-[11px] font-bold text-[#1D2B4F] border border-orange-200 rounded-lg bg-[#FFFDF9] hover:bg-orange-50 focus:outline-none focus:border-[#EE6330] cursor-pointer"
          >
            <option value="all">All themes · {statusCounts.total}</option>
            <option value="custom">My custom themes · {statusCounts.custom}</option>
            <option value="attention">Custom drafts (needs verify) · {statusCounts.attention}</option>
            <option value="draft">All drafts · {statusCounts.draft}</option>
            <option value="verified">Verified, not live · {statusCounts.verified}</option>
            <option value="live">Live · {statusCounts.active}</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {/* Availability lens: which theme is actually serving clients right now. */}
        <div className="relative">
          <Power className="w-3.5 h-3.5 text-[#EE6330] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            value={activeFilter}
            onChange={(e) => applyFilter({ active: e.target.value })}
            title="Filter by enabled / disabled state"
            className="appearance-none pl-8 pr-7 py-1.5 text-[11px] font-bold text-[#1D2B4F] border border-orange-200 rounded-lg bg-[#FFFDF9] hover:bg-orange-50 focus:outline-none focus:border-[#EE6330] cursor-pointer"
          >
            <option value="all">All states · {availCounts.total}</option>
            <option value="on">Enabled (live) · {availCounts.on}</option>
            <option value="off">Disabled (off) · {availCounts.off}</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {/* Visual text editor schema lens: exact 100% match vs anything below. */}
        <div className="relative">
          <Percent className="w-3.5 h-3.5 text-[#EE6330] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            value={schemaFilter}
            onChange={(e) => applyFilter({ schema: e.target.value })}
            title="Filter by visual text editor schema coverage"
            className={`appearance-none pl-8 pr-7 py-1.5 text-[11px] font-bold rounded-lg border hover:bg-orange-50 focus:outline-none focus:border-[#EE6330] cursor-pointer ${
              schemaFilter === 'all'
                ? 'text-[#1D2B4F] border-orange-200 bg-[#FFFDF9]'
                : schemaFilter === 'full'
                ? 'text-emerald-700 border-emerald-300 bg-emerald-50'
                : 'text-amber-700 border-amber-300 bg-amber-50'
            }`}
          >
            <option value="all">All schemas · {schemaCounts.total}</option>
            <option value="full">Schema 100% · {schemaCounts.full}</option>
            <option value="below">Below 100% · {schemaCounts.below}</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {filtersActive && (
          <button
            type="button"
            onClick={resetFilters}
            title="Clear industry, status, availability and search filters"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-orange-200 bg-orange-50 text-[10px] font-bold text-[#c2461c] hover:bg-orange-100"
          >
            <X className="w-3 h-3" /> Clear
          </button>
        )}

        {/* Search: debounced, with a clear button and Enter/Esc support. */}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyFilter({ q: search.trim() });
              if (e.key === 'Escape') {
                setSearch('');
                applyFilter({ q: '' });
              }
            }}
            placeholder="Search by theme name, tag or key…"
            className="w-full pl-8 pr-7 py-1.5 text-[11px] border border-orange-200 rounded-lg bg-white focus:outline-none focus:border-[#EE6330]"
          />
          {(search || query) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                applyFilter({ q: '' });
              }}
              title="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <span className="hidden sm:inline text-[11px] font-semibold text-gray-500 whitespace-nowrap">
          {total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}` : '0 themes'}
        </span>

        {/* Custom page size: type 10 / 20 / 50 (or pick a preset). */}
        <div className="flex items-center gap-1 whitespace-nowrap">
          <span className="text-[11px] text-gray-400">Show</span>
          <input
            type="number"
            min={1}
            max={100}
            value={pageSizeInput}
            onChange={(e) => setPageSizeInput(e.target.value)}
            onBlur={() => commitPageSize(pageSizeInput)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitPageSize(pageSizeInput);
            }}
            title="Themes per page (1–100)"
            className="w-14 px-1.5 py-1.5 text-[11px] text-center font-bold border border-orange-200 rounded-lg bg-white focus:outline-none focus:border-[#EE6330]"
          />
          <span className="text-[11px] text-gray-400">/ page</span>
          {[10, 20, 50].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => commitPageSize(n)}
              className={`px-1.5 py-1 rounded-md text-[10px] font-bold border ${
                Number(pageSize) === n
                  ? 'bg-[#EE6330] border-[#EE6330] text-white'
                  : 'border-orange-200 text-[#1D2B4F] hover:bg-orange-50'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      {justCreated && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#EE6330] bg-orange-50 px-3 py-2">
          <Sparkles className="w-4 h-4 text-[#EE6330]" />
          <span className="text-[11px] font-bold text-[#1D2B4F]">
            नई theme बन गई: {justCreated.label} — यहीं नीचे highlighted card है।
          </span>
          <a
            href={`/theme-preview/${encodeURIComponent(justCreated.key || '')}?edit=1&verify=1`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 text-[10px] font-bold text-white hover:bg-emerald-700"
          >
            <ShieldCheck className="w-3 h-3" /> Verify now
          </a>
          <button
            type="button"
            onClick={() => setJustCreated(null)}
            className="ml-auto p-1 rounded text-gray-400 hover:bg-white"
            title="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <SkeletonCards count={6} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredThemes.map((theme) => {
            const index = themes.findIndex((t) => t.id === theme.id);
            return (
            <div
              key={theme.id}
              className={`rounded-2xl border bg-white overflow-hidden shadow-sm transition hover:shadow-md ${
                justCreated && (justCreated.id === theme.id || justCreated.key === theme.key)
                  ? 'border-[#EE6330] ring-2 ring-[#EE6330]/40'
                  : theme.is_active
                  ? 'border-orange-100'
                  : 'border-gray-200 opacity-60'
              }`}
            >
              <div className="relative h-44 bg-gray-100 overflow-hidden">
                <ThemeLivePreview
                  src={`/theme-preview/${encodeURIComponent(theme.key)}`}
                  title={`${theme.label} live preview`}
                  height={640}
                />
                {/* The thumbnail opens the builder — same gesture a client uses. */}
                <button
                  type="button"
                  onClick={() => openBuilder(theme)}
                  title={`Open the visual editor for “${theme.label}”`}
                  className="absolute inset-0 z-10 flex items-end justify-center bg-slate-900/0 pb-3 opacity-0 transition hover:bg-slate-900/45 hover:opacity-100 focus:opacity-100"
                >
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EE6330] px-3 py-1.5 text-[11px] font-bold text-white shadow-lg">
                    <Pencil className="w-3 h-3" /> Edit this theme
                  </span>
                </button>
                <span
                  className={`absolute top-2 right-2 z-20 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    theme.is_active ? 'bg-emerald-500 text-white' : 'bg-gray-700 text-white'
                  }`}
                >
                  {theme.is_active ? 'Live' : 'Off'}
                </span>
                <span
                  className={`absolute top-2 left-2 z-20 px-2 py-0.5 rounded-full text-[10px] font-black shadow-sm ${
                    theme.schema_status === 'verified' ? 'bg-emerald-500 text-white' : 'bg-amber-500 text-white'
                  }`}
                  title={
                    theme.schema_status === 'verified'
                      ? '100% editable — verified & publishable'
                      : `${theme.schema_score || 0}% editable — must reach 100% to go Live`
                  }
                >
                  {theme.schema_status === 'verified' ? '100% ✓' : `${theme.schema_score || 0}%`}
                </span>
              </div>

              <div className="px-4 pt-3 pb-2">
                <div className="flex items-center gap-2">
                  <ThemeSwatches swatch={theme.swatch} accent={theme.accent} />
                  <span className="text-sm font-bold text-[#1D2B4F] truncate">{theme.label}</span>
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-100 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                    {String(theme.category || 'school').replace(/_/g, ' ')}
                  </span>
                  {theme.source === 'ai' && (
                    <span className="ml-auto shrink-0 px-1.5 py-0.5 rounded bg-orange-100 text-[9px] font-black uppercase tracking-wide text-[#c2461c]">AI</span>
                  )}
                  {!theme.is_system && (
                    <span className={`${theme.source === 'ai' ? '' : 'ml-auto'} shrink-0 px-1.5 py-0.5 rounded bg-indigo-100 text-[9px] font-black uppercase tracking-wide text-indigo-700`}>
                      CUSTOM
                    </span>
                  )}
                  {justCreated && (justCreated.id === theme.id || justCreated.key === theme.key) && (
                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#EE6330] text-[9px] font-black uppercase tracking-wide text-white">
                      NEW
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-gray-500 truncate">
                  {theme.tag || layoutLabel(theme.layout)}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 px-3 pb-3">
                <a
                  href={`/theme-preview/${encodeURIComponent(theme.key)}?edit=1&verify=1`}
                  target="_blank"
                  rel="noreferrer"
                  title="Open the visual schema checker"
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  <ShieldCheck className="w-3 h-3" /> Verify
                </a>
                {previewHref(theme.key) && (
                  <a
                    href={previewHref(theme.key)}
                    target="_blank"
                    rel="noreferrer"
                    title="Open the live theme in a new tab (read-only)"
                    className="min-w-[76px] inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-orange-200 bg-orange-50 text-[11px] font-bold text-[#c2461c] hover:bg-orange-100"
                  >
                    <ExternalLink className="w-3 h-3" /> View
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => openBuilder(theme)}
                  title="Open the visual editor (pages, menu, texts, images)"
                  className="flex-1 min-w-[92px] inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#EE6330] text-[11px] font-bold text-white hover:bg-[#d9561f]"
                >
                  <Pencil className="w-3 h-3" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => duplicate(theme)}
                  disabled={
                    busy === `duplicate-${theme.id}` || busy === 'order' || isPlatformTheme(theme)
                  }
                  title={
                    isPlatformTheme(theme)
                      ? 'The platform landing-page theme cannot be duplicated'
                      : 'Duplicate this theme into a new draft'
                  }
                  className="px-2 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {busy === `duplicate-${theme.id}` ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(theme)}
                  title="Theme settings (name, colours, design, AI copy)"
                  className="px-2 py-1.5 rounded-lg border border-gray-200 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleActive(theme)}
                  disabled={busy === `toggle-${theme.id}`}
                  title={theme.is_active ? 'Disable' : 'Enable'}
                  className="px-2 py-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  {theme.is_active ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => move(theme, -1)}
                  disabled={Number(theme.position ?? index) === 0 || busy === 'order'}
                  title="Move up"
                  className="px-2 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => move(theme, 1)}
                  disabled={Number(theme.position ?? index) >= total - 1 || busy === 'order'}
                  title="Move down"
                  className="px-2 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                {!theme.is_system && (
                  <button
                    type="button"
                    onClick={() => remove(theme)}
                    disabled={busy === `delete-${theme.id}`}
                    title="Delete theme"
                    className="px-2 py-1.5 rounded-lg border border-red-100 text-red-600 hover:bg-red-50 disabled:opacity-40"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
            );
          })}

          {filteredThemes.length === 0 && (
            <div className="rounded-2xl border border-dashed border-orange-200 bg-[#FFFDF9] p-8 text-center text-xs text-gray-500 md:col-span-2 xl:col-span-3">
              {filtersActive ? (
                <>
                  <div className="font-bold text-[#1D2B4F]">No themes match these filters.</div>
                  <div className="mt-1">
                    {categoryFilter !== 'all' && (
                      <>Industry: <b>{categoryOptions.find((c) => c.id === categoryFilter)?.label || categoryFilter}</b>{' '}</>
                    )}
                    {statusFilter !== 'all' && (
                      <>Status: <b>{statusOptionsLabel(statusFilter)}</b>{' '}</>
                    )}
                    {activeFilter !== 'all' && (
                      <>Availability: <b>{activeFilter === 'on' ? 'Enabled (live)' : 'Disabled (off)'}</b>{' '}</>
                    )}
                    {schemaFilter !== 'all' && (
                      <>Schema: <b>{schemaFilter === 'full' ? '100% match' : 'Below 100%'}</b>{' '}</>
                    )}
                    {query && <>Search: <b>{query}</b></>}
                  </div>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-3 px-3 py-1.5 rounded-lg bg-[#EE6330] text-[11px] font-bold text-white hover:bg-[#d9561f]"
                  >
                    Clear filters
                  </button>
                </>
              ) : (
                'No themes yet — create one with Add New Theme.'
              )}
            </div>
          )}

          <button
            type="button"
            onClick={openCreate}
            className="rounded-2xl border-2 border-dashed border-orange-200 bg-[#FFFDF9] min-h-[240px] flex flex-col items-center justify-center gap-2 text-[#EE6330] hover:bg-orange-50"
          >
            <Plus className="w-7 h-7" />
            <span className="text-xs font-bold">Add New Theme</span>
          </button>
        </div>
      )}

      {/* Pagination — the console only fetches/hydrates one page of live previews. */}
      {!loading && totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-orange-100 bg-white px-4 py-2.5">
          <span className="text-[11px] font-semibold text-gray-500">
            Page {page} of {totalPages} · {total} themes
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => gotoPage(1)}
              disabled={page === 1}
              className="px-2 py-1.5 rounded-lg border border-orange-200 text-[11px] font-bold text-[#1D2B4F] hover:bg-orange-50 disabled:opacity-40"
            >
              First
            </button>
            <button
              type="button"
              onClick={() => gotoPage(page - 1)}
              disabled={page === 1}
              className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg border border-orange-200 text-[11px] font-bold text-[#1D2B4F] hover:bg-orange-50 disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            {pageWindow(totalPages, page).map((p) =>
              typeof p === 'string' ? (
                <span key={p} className="px-1 text-[11px] font-bold text-gray-400">
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => gotoPage(p)}
                  className={`min-w-[28px] px-2 py-1.5 rounded-lg border text-[11px] font-bold ${
                    p === page
                      ? 'bg-[#EE6330] border-[#EE6330] text-white'
                      : 'border-orange-200 text-[#1D2B4F] hover:bg-orange-50'
                  }`}
                >
                  {p}
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => gotoPage(page + 1)}
              disabled={page === totalPages}
              className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg border border-orange-200 text-[11px] font-bold text-[#1D2B4F] hover:bg-orange-50 disabled:opacity-40"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => gotoPage(totalPages)}
              disabled={page === totalPages}
              className="px-2 py-1.5 rounded-lg border border-orange-200 text-[11px] font-bold text-[#1D2B4F] hover:bg-orange-50 disabled:opacity-40"
            >
              Last
            </button>
          </div>
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white shadow-xl my-6 flex flex-col max-h-[calc(100vh-3rem)]">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
                <Sparkles className="w-4 h-4 text-[#EE6330]" />
                {form.id && !justCreated ? 'Edit Theme' : 'Add New Theme'}
                <span className="ml-1 text-[10px] font-semibold text-gray-400">
                  Step {WIZARD_STEPS.indexOf(tab) + 1}/{WIZARD_STEPS.length} · {WIZARD_LABELS[tab]?.title}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setModal(false)} className="p-1 rounded-md text-gray-400 hover:bg-gray-100">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Industry-style stepper: numbered circles + connector, done = check. */}
            <div className="flex items-start gap-1 overflow-x-auto border-b border-gray-100 px-5 py-3">
              {WIZARD_STEPS.map((id, i) => {
                const current = tab === id;
                const currentIdx = WIZARD_STEPS.indexOf(tab);
                const done = i < currentIdx;
                return (
                  <div key={id} className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setTab(id)}
                      className="flex items-center gap-1.5 text-left"
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black border ${
                          current
                            ? 'bg-[#EE6330] border-[#EE6330] text-white'
                            : done
                            ? 'bg-emerald-500 border-emerald-500 text-white'
                            : 'bg-white border-gray-300 text-gray-400'
                        }`}
                      >
                        {done ? <Check className="w-3 h-3" /> : WIZARD_LABELS[id].n}
                      </span>
                      <span className="flex flex-col leading-tight">
                        <span className={`text-[11px] font-bold ${current ? 'text-[#EE6330]' : done ? 'text-[#1D2B4F]' : 'text-gray-500'}`}>
                          {WIZARD_LABELS[id].title}
                        </span>
                        <span className="text-[9px] text-gray-400">{WIZARD_LABELS[id].hint}</span>
                      </span>
                    </button>
                    {i < WIZARD_STEPS.length - 1 && (
                      <span className={`mx-1 h-px w-4 sm:w-6 ${done ? 'bg-emerald-400' : 'bg-gray-200'}`} />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {tab === 'setup' && (
                <div className="space-y-4">
                  <label className="block">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                      Kaunsi category ka theme banana hai?
                    </span>
                    <select
                      value={customCat ? '__custom' : form.category}
                      onChange={(e) => {
                        if (e.target.value === '__custom') {
                          setCustomCat(true);
                          setForm((f) => ({ ...f, category: '' }));
                          return;
                        }
                        setCustomCat(false);
                        changeCategory(e.target.value);
                      }}
                      className="mt-1 w-full px-2 py-2 text-xs border border-gray-200 rounded-lg bg-white"
                    >
                      {catalogItems.map((c) => (
                        <option key={c.key} value={c.key}>{c.label}{c.short ? ` — ${c.short}` : ''}</option>
                      ))}
                      <option value="__custom">+ Add custom category…</option>
                    </select>
                    {customCat && (
                      <input
                        value={form.category}
                        onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                        placeholder="e.g. dance-academy, law-firm, ngo"
                        className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg font-mono"
                      />
                    )}
                  </label>

                  <label className="block">
                    <span className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide text-gray-500">
                      Theme name
                      <span className="flex items-center gap-1">
                        <span className="px-1 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[8px] font-black uppercase tracking-wide text-emerald-700">
                          unique
                        </span>
                        <button
                          type="button"
                          onClick={() => refreshNames(form.category)}
                          className="px-1.5 py-0.5 rounded border border-gray-200 text-[9px] font-bold text-gray-600 hover:bg-gray-50 normal-case"
                          title="Fetch fresh names from the server"
                        >
                          <RefreshCw className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={rerollName}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-orange-200 text-[9px] font-bold text-[#c2461c] hover:bg-orange-50 normal-case"
                          title="Suggest another name"
                        >
                          <Sparkles className="w-2.5 h-2.5" /> Suggest
                        </button>
                      </span>
                    </span>
                    <input
                      value={form.label}
                      onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                      placeholder={`e.g. ${
                        remoteIdeas[0] ||
                        themeNameIdeas({
                          category: form.category,
                          layout: form.layout,
                          startIndex: total + 1,
                          taken: [],
                        })[0] ||
                        'Theme 48 · Modern'
                      }`}
                      className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]"
                    />
                    <div className="mt-1 flex flex-wrap gap-1">
                      {(remoteIdeas.length
                        ? remoteIdeas
                        : themeNameIdeas({
                            category: form.category,
                            layout: form.layout,
                            startIndex: total + 1,
                            taken: [],
                          })
                      )
                        .slice(0, 4)
                        .map((idea) => (
                          <button
                            key={idea}
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, label: idea }))}
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold ${
                              form.label === idea
                                ? 'border-[#EE6330] bg-orange-50 text-[#c2461c]'
                                : 'border-gray-200 text-gray-600 hover:border-[#EE6330]'
                            }`}
                          >
                            {idea}
                          </button>
                        ))}
                    </div>
                    <p className="mt-1 text-[9px] text-gray-500">
                      नाम duplicate हुआ तो server अपने आप <b>· 2</b> लगाकर unique बना देगा।
                    </p>
                  </label>

                  {/* AI brief — merged in from the old AI Theme Studio. */}
                  <div className="rounded-xl border border-[#EE6330]/40 bg-orange-50/60 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">
                        <Wand2 className="w-3 h-3" /> Let AI build it (optional)
                      </span>
                      {aiFilled && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-[9px] font-black uppercase tracking-wide text-emerald-700">
                          AI filled
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-600">
                      अपनी भाषा में लिखें — AI पूरी theme (sections, copy, colours) schema-compliant बना देगा।
                      <span className="block mt-0.5 text-gray-500">
                        <b className="capitalize">{String(form.category || 'school').replace(/_/g, ' ')}</b> ·{' '}
                        {categoryBrief(form.category).tip}
                      </span>
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        value={brief.brand}
                        onChange={(e) => setBrief((b) => ({ ...b, brand: e.target.value }))}
                        placeholder={categoryBrief(form.category).brand}
                        className="w-full px-2 py-1.5 text-[11px] border border-gray-200 rounded-lg bg-white"
                      />
                      <select
                        value={brief.language}
                        onChange={(e) => setBrief((b) => ({ ...b, language: e.target.value }))}
                        className="w-full px-2 py-1.5 text-[11px] border border-gray-200 rounded-lg bg-white"
                      >
                        {['English', 'Hindi', 'Hinglish'].map((l) => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                      </select>
                    </div>
                    <textarea
                      value={brief.notes}
                      onChange={(e) => setBrief((b) => ({ ...b, notes: e.target.value }))}
                      rows={2}
                      placeholder={categoryBrief(form.category).notes}
                      className="w-full px-2 py-1.5 text-[11px] border border-gray-200 rounded-lg bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => generateWithAi({ jump: true })}
                      disabled={aiBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2B4F] text-[11px] font-bold text-white hover:bg-[#16223f] disabled:opacity-60"
                    >
                      {aiBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                      {aiBusy ? 'Designing…' : 'Generate full theme with AI'}
                    </button>
                  </div>

                  <div className="rounded-lg border border-orange-200 bg-[#FFFDF9] p-3">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">
                      <Sparkles className="w-3 h-3" /> Recommended next
                    </div>
                    <p className="mt-1 text-[11px] text-gray-700">
                      <b>{(kit.templates || []).find((t) => t.id === recommendBlueprint(form.category, kit.recommendations).template)?.label || 'Classic Split'}</b>
                      {' — '}
                      {recommendBlueprint(form.category, kit.recommendations).reason}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        applyTemplate(recommendBlueprint(form.category, kit.recommendations).template);
                        setTab('blueprint');
                      }}
                      className="mt-2 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EE6330] text-[10px] font-bold text-white hover:bg-[#d9561f]"
                    >
                      Use this blueprint →
                    </button>
                  </div>
                </div>
              )}

              {tab === 'blueprint' && (
                <div className="space-y-4">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                      Recommended for {String(form.category || 'school').replace(/_/g, ' ')}
                    </div>
                    <p className="mt-0.5 text-[11px] text-emerald-800">{recommendBlueprint(form.category, kit.recommendations).reason}</p>
                  </div>

                  {aiFilled && (
                    <div className="rounded-lg border border-[#EE6330]/40 bg-orange-50 px-3 py-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">
                          AI-built structure · {String(form.design?.sections?.length || 0)} sections
                        </span>
                        <button
                          type="button"
                          onClick={() => generateWithAi({ jump: true })}
                          disabled={aiBusy}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#EE6330] bg-white text-[9px] font-bold text-[#c2461c] hover:bg-orange-100 disabled:opacity-60"
                        >
                          {aiBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <RefreshCw className="w-2.5 h-2.5" />}
                          Regenerate
                        </button>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {(form.design?.sections || []).map((s, i) => (
                          <span key={`${s}-${i}`} className="px-1.5 py-0.5 rounded bg-white border border-orange-200 text-[9px] font-semibold text-gray-600">
                            {s}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        Pre-built layout (schema-compliant)
                      </span>
                      <span className="text-[10px] text-emerald-600 font-semibold">visual editor ready</span>
                    </div>
                    <div className="mt-1 grid gap-2 sm:grid-cols-2">
                      {(kit.templates || []).map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => applyTemplate(tpl.id)}
                          className={`text-left px-3 py-2 rounded-lg border ${
                            templateId === tpl.id
                              ? 'border-[#EE6330] bg-orange-50'
                              : 'border-gray-200 hover:bg-gray-50'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-bold text-[#1D2B4F]">
                            <span className="flex items-center gap-1">
                              {tpl.label}
                              {recommendBlueprint(form.category, kit.recommendations).template === tpl.id && (
                                <span className="px-1 py-0.5 rounded bg-emerald-100 text-[8px] font-black uppercase tracking-wide text-emerald-700">
                                  Rec
                                </span>
                              )}
                            </span>
                            {templateId === tpl.id && <Check className="w-3.5 h-3.5 text-[#EE6330]" />}
                          </div>
                          <div className="text-[10px] text-gray-500 mt-0.5">{tpl.hint}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {(tpl.design?.sections || []).map((s) => (
                              <span key={s} className="px-1.5 py-0.5 rounded bg-white border border-gray-200 text-[9px] font-semibold text-gray-600">
                                {s}
                              </span>
                            ))}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    {Object.entries(kit.tokens || {}).map(([key, values]) => (
                      <label key={key} className="block">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                          {key.replace(/_/g, ' ')}
                        </span>
                        <select
                          value={form.design?.[key] || values[0]}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, design: { ...(f.design || {}), [key]: e.target.value } }))
                          }
                          className="mt-1 w-full px-2 py-1.5 text-xs border border-gray-200 rounded-lg bg-white capitalize"
                        >
                          {values.map((v) => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        Sections · click to add / remove, arrows reorder
                      </span>
                      <span className="text-[10px] text-gray-500">
                        {(form.design?.sections || []).length} / {(kit.sections || []).length}
                      </span>
                    </div>
                    <div className="mt-1 space-y-1">
                      {(form.design?.sections || []).map((sid, i) => {
                        const meta = (kit.sections || []).find((s) => s.id === sid);
                        return (
                          <div key={`${sid}-${i}`} className="flex items-center gap-2 rounded-lg border border-gray-200 px-2 py-1.5 bg-white">
                            <span className="w-5 text-[10px] font-bold text-gray-400">{i + 1}</span>
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-bold text-[#1D2B4F]">{meta?.label || sid}</div>
                              <div className="text-[10px] text-gray-500 truncate">{meta?.note || 'schema section'}</div>
                            </div>
                            <button type="button" onClick={() => moveSection(i, -1)} disabled={i === 0} className="px-1 text-gray-400 hover:text-[#EE6330] disabled:opacity-30">
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button type="button" onClick={() => moveSection(i, 1)} disabled={i === (form.design?.sections || []).length - 1} className="px-1 text-gray-400 hover:text-[#EE6330] disabled:opacity-30">
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button type="button" onClick={() => toggleSection(sid)} className="px-1 text-gray-400 hover:text-red-500">
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {(kit.sections || [])
                        .filter((s) => !(form.design?.sections || []).includes(s.id))
                        .map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => toggleSection(s.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed border-gray-300 text-[10px] font-semibold text-gray-600 hover:border-[#EE6330] hover:text-[#EE6330]"
                          >
                            <Plus className="w-3 h-3" /> {s.label}
                          </button>
                        ))}
                    </div>
                  </div>

                  <p className="text-[10px] text-gray-500">
                    Blueprint में सिर्फ़ approved schema sections हैं — इसलिए नई theme पहले से 100% editable होती है।
                    पुरानी theme की तरह पहले Verify चलाएँ, फिर Live करें।
                  </p>
                </div>
              )}

              {tab === 'structure' && (
                <div className="space-y-3">
                  {/* Compliance summary first — a non-technical user only needs
                      this card to know the theme is safe to publish. */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-emerald-700">
                        <ShieldCheck className="w-3.5 h-3.5" /> Schema ready
                      </span>
                      <span className="text-[10px] font-bold text-emerald-700">
                        {validateThemeSections(form.design || {}).ok ? '100% in contract' : 'Needs review'}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-[10px]">
                      <div className="rounded bg-white border border-emerald-100 px-2 py-1">
                        <div className="text-gray-500">Sections</div>
                        <div className="font-bold text-[#1D2B4F]">{(form.design?.sections || []).length} (all schema ids)</div>
                      </div>
                      <div className="rounded bg-white border border-emerald-100 px-2 py-1">
                        <div className="text-gray-500">Built by</div>
                        <div className="font-bold text-[#1D2B4F]">{aiFilled ? 'AI draft' : 'Blueprint'}</div>
                      </div>
                      <div className="rounded bg-white border border-emerald-100 px-2 py-1">
                        <div className="text-gray-500">Colours</div>
                        <div className="flex items-center gap-1 font-bold text-[#1D2B4F]">
                          <span className="w-3 h-3 rounded border border-white" style={{ background: form.swatch }} />
                          <span className="w-3 h-3 rounded border border-white" style={{ background: form.accent }} />
                          {form.swatch} / {form.accent}
                        </div>
                      </div>
                      <div className="rounded bg-white border border-emerald-100 px-2 py-1">
                        <div className="text-gray-500">Starts as</div>
                        <div className="font-bold text-[#1D2B4F]">{form.is_active ? 'Live (after verify)' : 'Draft'}</div>
                      </div>
                    </div>
                    <p className="mt-2 text-[10px] text-emerald-800">
                      Create के बाद हर theme को Verify में 100% editable मिलना चाहिए — तभी Live होगी।
                    </p>
                  </div>

                  <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-1">Build rules</div>
                    <ul className="space-y-1">
                      {(kit.rules || []).map((rule) => (
                        <li key={rule} className="text-[10px] text-gray-600 flex gap-1.5">
                          <Check className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{rule}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        design + content JSON
                      </span>
                      <span className="text-[10px] text-gray-500">paste to import</span>
                    </div>
                    <textarea
                      value={structure}
                      onChange={(e) => applyStructure(e.target.value)}
                      onBlur={(e) => applyStructure(e.target.value)}
                      rows={12}
                      spellCheck={false}
                      className="mt-1 w-full px-2 py-2 text-[10px] font-mono border border-gray-200 rounded-lg bg-white"
                    />
                    <div className="mt-1 flex items-center justify-between gap-2">
                      {structureError ? (
                        <p className="text-[10px] font-semibold text-red-600">{structureError}</p>
                      ) : (
                        <p className="text-[10px] text-emerald-600">Valid — sections match the visual editor schema.</p>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setForm((f) => ({ ...f, design: designFromTemplate(templateId || kit.templates?.[0]?.id, form.swatch, form.accent) }));
                          setStructure(
                            JSON.stringify({ design: designFromTemplate(templateId || kit.templates?.[0]?.id, form.swatch, form.accent), content: form.content || {} }, null, 2)
                          );
                          setStructureError('');
                        }}
                        className="shrink-0 px-2 py-1 rounded border border-gray-200 text-[10px] font-bold text-gray-600 hover:bg-gray-50"
                      >
                        Reset to starter
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-gray-500">
                    Developer path: यहाँ design spec डालें (sections, colors, tokens). Server unknown section ids को ignore करके warning देता है।
                  </p>
                </div>
              )}

              {tab === 'identity' && (
              <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide text-gray-500">
                    Theme name
                    <button
                      type="button"
                      onClick={rerollName}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-orange-200 text-[9px] font-bold text-[#c2461c] hover:bg-orange-50 normal-case"
                      title="Suggest another name"
                    >
                      <Sparkles className="w-2.5 h-2.5" /> Suggest
                    </button>
                  </span>
                  <input
                    value={form.label}
                    onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                    placeholder="e.g. Theme 48 · Modern School"
                    className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Tag / board</span>
                  <input
                    value={form.tag}
                    onChange={(e) => setForm((f) => ({ ...f, tag: e.target.value }))}
                    placeholder="e.g. Theme 48 · CBSE"
                    className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]"
                  />
                </label>
                <label className="block">
                  <span className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide text-gray-500">
                    Design number
                    <span className="text-[9px] font-semibold normal-case text-gray-400">
                      Clients quote this: “theme #37”
                    </span>
                  </span>
                  <input
                    type="number"
                    min="1"
                    value={form.theme_no ?? ''}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, theme_no: e.target.value === '' ? null : Number(e.target.value) }))
                    }
                    placeholder="Auto — next free number"
                    className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]"
                  />
                </label>
              </div>

              {/* Context is owned by earlier steps — show it, never re-edit it here. */}
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[9px] font-bold uppercase tracking-wide text-gray-500">Category</div>
                    <div className="text-[11px] font-bold text-[#1D2B4F] truncate capitalize">
                      {String(form.category || 'school').replace(/_/g, ' ')}
                    </div>
                  </div>
                  <button type="button" onClick={() => setTab('setup')} className="shrink-0 text-[9px] font-bold text-[#EE6330] hover:underline">
                    Change
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                  <div className="min-w-0">
                    <div className="text-[9px] font-bold uppercase tracking-wide text-gray-500">Blueprint</div>
                    <div className="text-[11px] font-bold text-[#1D2B4F] truncate">
                      {(kit.templates || []).find((t) => t.id === templateId)?.label || 'Custom'}
                      <span className="ml-1 font-semibold text-gray-500">
                        · {(form.design?.sections || []).length} sections
                      </span>
                    </div>
                  </div>
                  <button type="button" onClick={() => setTab('blueprint')} className="shrink-0 text-[9px] font-bold text-[#EE6330] hover:underline">
                    Change
                  </button>
                </div>
              </div>

              {/* Curated palettes — one click sets BOTH colours, always legible. */}
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Palette presets</span>
                <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {PALETTES.map((p) => {
                    const active =
                      String(form.swatch).toLowerCase() === p.primary && String(form.accent).toLowerCase() === p.accent;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setForm((f) => ({ ...f, swatch: p.primary, accent: p.accent }));
                          setColourDraft({ primary: p.primary, accent: p.accent });
                        }}
                        className={`rounded-lg border overflow-hidden text-left ${
                          active ? 'border-[#EE6330] ring-1 ring-[#EE6330]/40' : 'border-gray-200 hover:border-gray-300'
                        }`}
                        title={`${p.label} · ${p.primary} / ${p.accent}`}
                      >
                        <span className="block h-6" style={{ background: `linear-gradient(135deg, ${p.primary}, ${p.accent})` }} />
                        <span className="block px-1.5 py-1 text-[9px] font-bold text-gray-600 truncate">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ['primary', 'Primary colour', 'Brand, hero, buttons'],
                  ['accent', 'Accent colour', 'CTAs, highlights, badges'],
                ].map(([field, label, hint]) => {
                  const value = form[field];
                  const draft = colourDraft[field];
                  const valid = isHex(value);
                  return (
                    <div key={field} className="rounded-lg border border-gray-200 p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
                        <span className="text-[9px] text-gray-400">{hint}</span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <input
                          type="color"
                          value={valid ? value : '#000000'}
                          onChange={(e) => {
                            const hex = normalizeHex(e.target.value);
                            if (!hex) return;
                            setForm((f) => ({ ...f, [field]: hex }));
                            setColourDraft((d) => ({ ...d, [field]: hex }));
                          }}
                          className="w-9 h-9 rounded cursor-pointer border border-gray-200 bg-white shrink-0"
                        />
                        <input
                          value={draft}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setColourDraft((d) => ({ ...d, [field]: raw }));
                            const hex = normalizeHex(raw);
                            if (hex) setForm((f) => ({ ...f, [field]: hex }));
                          }}
                          onBlur={() => setColourDraft((d) => ({ ...d, [field]: form[field] }))}
                          spellCheck={false}
                          className={`w-24 px-2 py-2 text-xs font-mono border rounded-lg ${
                            valid ? 'border-gray-200' : 'border-red-300 bg-red-50'
                          }`}
                        />
                        {field === 'accent' && (
                          <button
                            type="button"
                            onClick={() => {
                              const hex = suggestAccent(form.swatch);
                              setForm((f) => ({ ...f, accent: hex }));
                              setColourDraft((d) => ({ ...d, accent: hex }));
                            }}
                            className="px-2 py-1.5 rounded-lg border border-gray-200 text-[9px] font-bold text-gray-600 hover:bg-gray-50"
                            title="Pick a readable accent for the current primary"
                          >
                            Auto
                          </button>
                        )}
                      </div>
                      {!valid && <p className="mt-1 text-[9px] font-semibold text-red-600">Use a 6-digit hex, e.g. #00703c</p>}
                    </div>
                  );
                })}
              </div>

              <p className="text-[10px] text-gray-500">
                Contrast: <b>{readableInk(form.swatch) === '#ffffff' ? 'white' : 'dark'}</b> text on the primary colour — AA safe.
              </p>

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                    {form.id ? 'Live preview (exactly what clients see)' : 'Wireframe preview (live render after save)'}
                  </span>
                  <span className={`text-[10px] font-bold ${form.id ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {form.id ? 'LIVE' : 'DRAFT'}
                  </span>
                </div>
                <div className="mt-1 rounded-lg border border-gray-200 overflow-hidden h-48 bg-white">
                  {form.id ? (
                    <ThemeLivePreview
                      src={`/theme-preview/${encodeURIComponent(
                        themes.find((t) => t.id === form.id)?.key || form.layout
                      )}`}
                      title="Theme live preview"
                      height={600}
                    />
                  ) : (
                    <div className="h-full flex flex-col">
                      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-gray-100">
                        <div className="flex items-center gap-1.5">
                          <span className="w-3.5 h-3.5 rounded" style={{ background: form.swatch }} />
                          <span className="text-[9px] font-black text-[#1D2B4F]">{form.label || 'Your theme'}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          {[0, 1, 2, 3].map((i) => (
                            <span key={i} className="w-6 h-1 rounded-full bg-gray-200" />
                          ))}
                        </div>
                      </div>
                      <div
                        className="px-3 py-3 flex-1"
                        style={{ background: `linear-gradient(135deg, ${form.swatch}, ${form.accent})` }}
                      >
                        <div className="text-[10px] font-black leading-tight" style={{ color: readableInk(form.swatch) }}>
                          {form.content?.hero_title || form.label || 'Hero headline'}
                        </div>
                        <div className="mt-1 h-1 w-3/4 rounded" style={{ background: readableInk(form.swatch), opacity: 0.35 }} />
                        <div className="mt-1 h-1 w-1/2 rounded" style={{ background: readableInk(form.swatch), opacity: 0.25 }} />
                        <div className="mt-2 flex gap-1">
                          <span
                            className="px-2 py-0.5 rounded text-[8px] font-bold"
                            style={{ background: form.accent, color: readableInk(form.accent) }}
                          >
                            Primary CTA
                          </span>
                          <span
                            className="px-2 py-0.5 rounded text-[8px] font-bold border"
                            style={{ borderColor: readableInk(form.swatch), color: readableInk(form.swatch) }}
                          >
                            Secondary
                          </span>
                        </div>
                      </div>
                      <div className="px-2.5 py-2 grid grid-cols-3 gap-1.5">
                        {Array.from({ length: 3 }).map((_, i) => (
                          <div key={i} className="rounded border border-gray-200 bg-gray-50 h-8 p-1">
                            <div className="h-1 w-6 rounded mb-1" style={{ background: form.swatch, opacity: 0.7 }} />
                            <div className="h-1 w-8 rounded bg-gray-200" />
                          </div>
                        ))}
                      </div>
                      <div className="px-2.5 pb-2 flex flex-wrap gap-1">
                        {(form.design?.sections || []).map((s, i) => (
                          <span
                            key={`${s}-${i}`}
                            className={`px-1.5 py-0.5 rounded text-[8px] font-bold border ${
                              s === 'hero' ? 'text-white border-transparent' : 'bg-white border-gray-200 text-gray-500'
                            }`}
                            style={s === 'hero' ? { background: form.swatch } : undefined}
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-gray-500">
                  {form.id
                    ? 'यही render clients को दिखेगा — colours, hero style और section order इसी से आते हैं।'
                    : 'Wireframe colours और section order दिखा रहा है। Save करने के बाद असली render यहाँ आ जाएगा।'}
                </p>
              </div>

              <details className="rounded-lg border border-gray-200 px-3 py-2">
                <summary className="cursor-pointer text-[10px] font-bold uppercase tracking-wide text-gray-500">
                  Starter copy &amp; advanced
                </summary>
                <div className="mt-2 space-y-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-[9px] font-bold uppercase tracking-wide text-gray-500">Hero headline</span>
                      <input
                        value={form.content?.hero_title || ''}
                        onChange={(e) => setForm((f) => ({ ...f, content: { ...(f.content || {}), hero_title: e.target.value } }))}
                        placeholder="Blank = industry demo copy"
                        className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[9px] font-bold uppercase tracking-wide text-gray-500">Hero subtitle</span>
                      <input
                        value={form.content?.hero_subtitle || ''}
                        onChange={(e) => setForm((f) => ({ ...f, content: { ...(f.content || {}), hero_subtitle: e.target.value } }))}
                        placeholder="Blank = industry demo copy"
                        className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="text-[9px] font-bold uppercase tracking-wide text-gray-500">Card thumbnail</span>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {SAMPLE_IMAGES.map((img) => (
                        <button
                          key={img}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, image: img }))}
                          className={`w-10 h-7 rounded overflow-hidden border-2 ${
                            form.image === img ? 'border-[#EE6330]' : 'border-gray-200'
                          }`}
                        >
                          <img src={resolveMediaUrl(img)} alt="sample" className="w-full h-full object-cover" />
                        </button>
                      ))}
                      <input
                        value={form.image}
                        onChange={(e) => setForm((f) => ({ ...f, image: e.target.value }))}
                        placeholder="/samples/... or https://…"
                        className="flex-1 min-w-[160px] px-2 py-1.5 text-[10px] border border-gray-200 rounded-lg font-mono"
                      />
                    </div>
                  </label>

                  {form.id && (
                    <label className="block">
                      <span className="text-[9px] font-bold uppercase tracking-wide text-gray-500">Legacy layout family</span>
                      <select
                        value={form.layout}
                        onChange={(e) => setForm((f) => ({ ...f, layout: e.target.value }))}
                        className="mt-1 w-full px-2 py-1.5 text-xs border border-gray-200 rounded-lg bg-white"
                      >
                        {LAYOUT_OPTIONS.map((o) => (
                          <option key={o.id} value={o.id}>{o.label}</option>
                        ))}
                      </select>
                      <span className="text-[9px] text-gray-400">
                        सिर्फ़ पुराने system layouts के लिए — custom themes अपने blueprint से render होती हैं।
                      </span>
                    </label>
                  )}
                </div>
              </details>

              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Description</span>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  rows={2}
                  placeholder="Short description shown on the theme card."
                  className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]"
                />
              </label>

              <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2">
                <div>
                  <div className="text-xs font-semibold text-[#1D2B4F]">Live for clients</div>
                  <div className="text-[10px] text-gray-500">Disabled themes disappear from the builder and sample gallery.</div>
                </div>
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, is_active: !f.is_active }))}
                  className={`w-11 h-6 rounded-full transition-colors ${form.is_active ? 'bg-emerald-500' : 'bg-gray-300'}`}
                >
                  <span
                    className={`block w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      form.is_active ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
              </div>
              )}

              {tab === 'check' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-emerald-700">
                      <ShieldCheck className="w-3.5 h-3.5" /> Last gate — visual text editor
                    </div>
                    <p className="mt-1 text-[11px] text-emerald-900">
                      Theme को असली preview में edit mode पर render करके हर text और image check होगी।
                      सिर्फ़ 100% editable होने पर ही <b>Create now</b> unlock होगा।
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] sm:grid-cols-4">
                      <div className="rounded bg-white border border-emerald-100 px-2 py-1">
                        <div className="text-gray-500">Sections</div>
                        <div className="font-bold text-[#1D2B4F]">{(form.design?.sections || []).length}</div>
                      </div>
                      <div className="rounded bg-white border border-emerald-100 px-2 py-1">
                        <div className="text-gray-500">In schema</div>
                        <div className="font-bold text-[#1D2B4F]">
                          {validateThemeSections(form.design || {}).ok ? 'Yes' : 'No'}
                        </div>
                      </div>
                      <div className="rounded bg-white border border-emerald-100 px-2 py-1">
                        <div className="text-gray-500">Save as</div>
                        <div className="font-bold text-[#1D2B4F]">{form.is_active ? 'Live' : 'Draft'}</div>
                      </div>
                      <div className="rounded bg-white border border-emerald-100 px-2 py-1">
                        <div className="text-gray-500">Editable</div>
                        <div className={`font-bold ${check?.score === 100 ? 'text-emerald-600' : 'text-amber-600'}`}>
                          {check ? `${check.score}%` : '—'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={runEditorCheck}
                    disabled={checking || saving}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1D2B4F] text-xs font-bold text-white hover:bg-[#16223f] disabled:opacity-60"
                  >
                    {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    {checking ? 'Rendering & scanning…' : check ? 'Re-run check' : 'Run visual editor check'}
                  </button>

                  {checkError && (
                    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-700">
                      {checkError}
                    </p>
                  )}

                  {check && (
                    <div
                      className={`rounded-xl border p-3 ${
                        check.score === 100 ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className={`text-[11px] font-black ${check.score === 100 ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {check.score === 100 ? '100% editable — ready to create' : `${check.score}% editable — not publishable yet`}
                        </span>
                        <span className="text-[10px] font-bold text-gray-500">{check.score}/100</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-white overflow-hidden">
                        <div
                          className={`h-full ${check.score === 100 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                          style={{ width: `${Math.max(3, check.score)}%` }}
                        />
                      </div>

                      {Array.isArray(check.nonEditable) && check.nonEditable.length > 0 && (
                        <div className="mt-3">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700">
                            Fix these {check.nonEditable.length} piece(s)
                          </div>
                          <ul className="mt-1 max-h-32 overflow-y-auto space-y-0.5">
                            {check.nonEditable.slice(0, 12).map((m, i) => (
                              <li key={`${m.label}-${i}`} className="text-[10px] text-gray-600 flex gap-1.5">
                                <span className="text-amber-500">•</span>
                                <span className="truncate">
                                  <b className="capitalize">{m.section}</b> · {m.label}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setTab('blueprint')}
                              className="px-2 py-1 rounded-lg border border-gray-200 bg-white text-[10px] font-bold text-gray-700 hover:bg-gray-50"
                            >
                              Change blueprint
                            </button>
                            <button
                              type="button"
                              onClick={() => generateWithAi({ jump: false })}
                              disabled={aiBusy}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1D2B4F] text-[10px] font-bold text-white disabled:opacity-60"
                            >
                              {aiBusy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Wand2 className="w-2.5 h-2.5" />}
                              Rebuild with AI
                            </button>
                            {form.key && (
                              <a
                                href={`/theme-preview/${encodeURIComponent(form.key)}?edit=1&verify=1`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                              >
                                Open in visual editor
                              </a>
                            )}
                          </div>
                        </div>
                      )}

                      {check.score === 100 && (
                        <p className="mt-2 text-[10px] text-emerald-800">
                          हर section का text और image editable है — अब नीचे <b>Create now</b> दबाएँ।
                        </p>
                      )}
                    </div>
                  )}

                  <p className="text-[10px] text-gray-500">
                    Check चलाते ही theme Draft के रूप में save होती है (clients को नहीं दिखती), फिर scan होती है।
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-gray-100 px-5 py-3">
              <span className="text-[10px] font-semibold text-gray-400">
                Step {WIZARD_STEPS.indexOf(tab) + 1} of {WIZARD_STEPS.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModal(false)}
                  className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                >
                  Cancel
                </button>
                {WIZARD_STEPS.indexOf(tab) > 0 && (
                  <button
                    type="button"
                    onClick={() => setTab(WIZARD_STEPS[WIZARD_STEPS.indexOf(tab) - 1])}
                    className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                  >
                    Back
                  </button>
                )}
                {WIZARD_STEPS.indexOf(tab) < WIZARD_STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (tab === 'setup') {
                        if (!form.label.trim()) {
                          toast.error('Theme name is required');
                          return;
                        }
                        if (!String(form.category || '').trim()) {
                          toast.error('Pick a category or type a custom one');
                          return;
                        }
                      }
                      if (tab === 'identity') {
                        const p = normalizeHex(form.swatch);
                        const a = normalizeHex(form.accent);
                        if (!p || !a) {
                          toast.error('Colours must be 6-digit hex values (e.g. #00703c)');
                          return;
                        }
                        if (p === a) {
                          toast.error('Primary and accent colours must differ');
                          return;
                        }
                        setColourDraft({ primary: p, accent: a });
                      }
                      if (tab === 'structure' && !validateThemeSections(form.design || {}).ok) {
                        toast.error('Some sections are outside the visual-editor schema.');
                        return;
                      }
                      setTab(WIZARD_STEPS[WIZARD_STEPS.indexOf(tab) + 1]);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2B4F] text-xs font-bold text-white hover:bg-[#16223f]"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => save({ requireVerified: true })}
                    disabled={saving || Number(check?.score) !== 100}
                    title={
                      Number(check?.score) === 100
                        ? 'Create the theme'
                        : 'Run the visual editor check and reach 100% first'
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed ${
                      Number(check?.score) === 100 ? 'bg-[#EE6330] hover:bg-[#d9561f]' : 'bg-gray-400'
                    }`}
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    {form.id && !justCreated ? 'Save changes' : 'Create now'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <CategoryManagerModal
        open={categoriesOpen}
        onClose={() => setCategoriesOpen(false)}
        onSaved={() => {
          refreshCatalog();
          load();
        }}
      />
    </div>
  );
}
