// Starter chips for the AI Studio composer.
//
// They are built from the client's OWN details (brand, city, board) instead of
// one fixed list per vertical, so a school in Jaipur never sees a Nagpur
// example and a cafe never sees "CBSE". A chip whose placeholder cannot be
// filled from real data is dropped — that is what removes the unrelated ones.
import { CATEGORY_LABEL } from './siteCategories';
import { siteCopy } from './siteCategoryCopy';

const EDU = ['school', 'coaching', 'university'];

// {brand} {city} {board} {noun} {entity} are filled from the client profile.
const TEMPLATES = {
  school: [
    '{board} school in {city} with strong board results',
    '{brand}: modern campus with STEM, robotics and sports',
    'Warm, traditional school in {city} with a strong values record',
    '{brand}: small class sizes and a safe, well-connected campus',
  ],
  coaching: [
    '{brand}: {city} coaching with top-rank mentors',
    'Small-batch coaching in {city} with a daily doubt desk',
    '{brand}: foundation and target batches with weekly tests',
    'Result-focused coaching in {city} with parent progress reports',
  ],
  university: [
    '{brand}: modern university with strong placements',
    'Research-first campus in {city} with global tie-ups',
    '{brand}: affordable degree programmes with scholarships',
    'Industry-linked university in {city} with campus placements',
  ],
  digital_marketing: [
    '{brand}: performance marketing agency for D2C brands',
    'SEO and paid-ads studio in {city} with case studies',
    '{brand}: brand, content and growth retainers',
    'Lead-generation agency in {city} with monthly reporting',
  ],
  real_estate: [
    '{brand}: premium residential projects with RERA clarity',
    'Property advisory in {city} with verified listings',
    '{brand}: commercial leasing and investment advisory',
    'Site-visit-led realty team in {city} with transparent pricing',
  ],
  pharmacy: [
    '{brand}: neighbourhood pharmacy with home delivery',
    '24×7 chemist in {city} with genuine medicines',
    '{brand}: refill reminders and fast local delivery',
    'Family pharmacy in {city} with health essentials',
  ],
  pathology: [
    '{brand}: NABL diagnostic lab with home collection',
    'Fast digital reports in {city}, reviewed by doctors',
    '{brand}: full-body health checkup packages',
    'Walk-in lab in {city} with same-day reporting',
  ],
  tax: [
    '{brand}: tax filing and compliance for MSMEs',
    '{city} CA firm for ITR, GST and bookkeeping',
    '{brand}: tax planning on a fixed-fee model',
    'Audit and payroll support in {city}',
  ],
  it_consultancy: [
    '{brand}: software and cloud delivery for growing teams',
    '{city} consultancy with fixed-scope discovery sprints',
    '{brand}: web platforms, data pipelines and managed cloud',
    'Fractional CTO and engineering support in {city}',
  ],
  gym: [
    '{brand}: strength-first gym with certified coaches',
    'Small-group training studio in {city}',
    '{brand}: personal training with a nutrition plan',
    'Beginner-friendly fitness studio in {city} with free trial',
  ],
  hospital: [
    '{brand}: multispeciality clinic with 24×7 OPD',
    'Specialist doctors in {city} with same-day appointments',
    '{brand}: cashless insurance and diagnostics under one roof',
    'Family hospital in {city} with emergency care',
  ],
  factory: [
    '{brand}: MSME manufacturer with a product catalogue',
    'Factory in {city} with bulk quotes and inspection sheets',
    '{brand}: certified production and dispatch across India',
    'Industrial works in {city} taking OEM and trader enquiries',
  ],
  local_service: [
    '{brand}: salon and studio with a published rate card',
    'Local service in {city} with booking slots on WhatsApp',
    '{brand}: bridal, boutique and repair with listed prices',
    'Neighbourhood studio in {city} taking same-day bookings',
  ],
  pg: [
    '{brand}: girls PG with listed rent and room visits',
    'Hostel in {city} with meals, Wi-Fi and a resident warden',
    '{brand}: co-living rooms near campus with Sunday parent visits',
    'Paying guest accommodation in {city} with single and sharing rooms',
  ],
  food: [
    '{brand}: pure veg home tiffin with a weekly menu',
    'Tiffin kitchen in {city} delivering lunch and dinner',
    '{brand}: meal plans and office catering with listed prices',
    'Home-style dabba service in {city} with sector delivery',
  ],
  professional: [
    '{brand}: construction and glass packages with a free consultation',
    'Trade practice in {city} with project photos and written quotes',
    '{brand}: site work, CCTV and fit-out with a named callback',
    'Professional practice in {city} for consultation and handover',
  ],
  local: [
    '{brand}: trusted {city} business with online booking',
    'Neighbourhood favourite in {city} with loyal regulars',
    '{brand}: clear pricing and quick service',
    'Local business in {city} with home service and walk-ins',
  ],
};

// Chips that would read as another industry. A non-education build must never
// show CBSE/board/classes wording; a school must not show retail/booking copy.
const SCHOOL_WORDS = /\b(cbse|icse|igcse|ib|board results?|class(es)? (i|v|vi|vii|viii|ix|x|xi|xii)\b|nursery|kindergarten|principal|academic year|session 20)/i;
const BUSINESS_WORDS = /\b(home delivery|walk-in|booking|appointments?|menu|salon|gym|chef|clinic hours|price list)\b/i;

function tidy(text) {
  return String(text)
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.:;])/g, '$1')
    .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')
    .trim();
}

function fill(template, ctx) {
  let missing = false;
  const text = String(template).replace(/\{(\w+)\}/g, (_, key) => {
    const val = String(ctx[key] || '').trim();
    if (!val) missing = true;
    return val;
  });
  if (missing || /\{\w+\}/.test(text)) return '';
  return tidy(text);
}

function boardShort(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  // Prefill may hold "CBSE Affiliated · Nursery to XII" — the chip only wants
  // the board name, never the classes.
  const hit = raw.match(/\b(cbse|icse|igcse|ib|caie|cambridge|state board|matriculation)\b/i);
  if (hit) return hit[1].toUpperCase() === 'IB' ? 'IB' : hit[0];
  return raw.split(/\s*[·•|,]\s*/)[0].replace(/\s*affiliated$/i, '').trim();
}

/** True when a chip actually belongs to this vertical. */
export function promptFitsCategory(text, category) {
  const id = String(category || '').toLowerCase();
  const t = String(text || '');
  if (!t) return false;
  if (EDU.includes(id)) return !BUSINESS_WORDS.test(t);
  return !SCHOOL_WORDS.test(t);
}

/**
 * Category-aware starter chips, personalised from the client profile.
 * @param {string} category  resolved vertical key
 * @param {{brand?:string, city?:string, board?:string}} [ctx] real client details
 */
export function sitePrompts(category, ctx = {}) {
  const id = String(category || '').toLowerCase();
  const copy = siteCopy(id);
  const label = CATEGORY_LABEL[id] || copy.entity || 'Business';
  const scope = {
    brand: String(ctx.brand || '').trim(),
    city: String(ctx.city || '').trim(),
    board: boardShort(ctx.board),
    noun: label,
    entity: copy.entity || label,
  };

  const out = [];
  (TEMPLATES[id] || []).forEach((tpl) => {
    const text = fill(tpl, scope);
    if (text && !out.includes(text) && promptFitsCategory(text, id)) out.push(text);
  });

  // Nothing personalisable (a brand-new client): keep generic, but still
  // category-specific and never school copy for a shop.
  if (!out.length) {
    const generic = [
      `${label} with a clear service menu and pricing`,
      `${scope.entity} with testimonials and a lead form`,
      `${label} in ${scope.city || 'your city'} with locations, timings and FAQs`,
    ];
    generic.forEach((t) => {
      if (!out.includes(t) && promptFitsCategory(t, id)) out.push(t);
    });
  }
  return out.slice(0, 3);
}
