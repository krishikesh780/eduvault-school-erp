import { resolveMediaUrl } from '../api/client';
import { stockImageSlots } from './themeStockImages';

// The six image slots every theme can render. Keys are shared with the backend
// (`THEME_IMAGE_KEYS`) so uploads work for every business category — only the
// wording and the default stock set change per category.
const SLOT_KEYS = ['hero_campus', 'classroom', 'admissions', 'campus_life', 'stats_banner', 'enquiry_banner'];

const SCHOOL_LABELS = {
  hero_campus: 'Main Hero / Campus Building',
  classroom: 'Smart Classrooms & Academics',
  admissions: 'Admissions & Students Banner',
  campus_life: 'Campus Life & Cultural Events',
  stats_banner: 'Campus Tour & Academic Block',
  enquiry_banner: 'Admission Enquiry / CTA Banner',
};

// Per-category slot wording — a gym never sees "Smart Classrooms".
const CATEGORY_LABELS = {
  school: SCHOOL_LABELS,
  coaching: {
    hero_campus: 'Hero / Classroom Building',
    classroom: 'Batches, Faculty & Study Material',
    admissions: 'Admissions & Toppers Banner',
    campus_life: 'Results, Events & Activities',
    stats_banner: 'Centre Tour & Facilities',
    enquiry_banner: 'Admission Enquiry / CTA Banner',
  },
  university: {
    hero_campus: 'Hero / University Campus',
    classroom: 'Faculties, Labs & Research',
    admissions: 'Admissions & Placements Banner',
    campus_life: 'Campus Life & Student Events',
    stats_banner: 'Campus Tour & Infrastructure',
    enquiry_banner: 'Admission Enquiry / CTA Banner',
  },
  digital_marketing: {
    hero_campus: 'Hero / Studio & Team',
    classroom: 'Services, Campaigns & Work',
    admissions: 'Proposal & Onboarding Banner',
    campus_life: 'Case Studies & Client Work',
    stats_banner: 'Office, Culture & Process',
    enquiry_banner: 'Get a Proposal / CTA Banner',
  },
  real_estate: {
    hero_campus: 'Hero / Project Elevation',
    classroom: 'Interiors, Amenities & Layouts',
    admissions: 'Site Visit & Booking Banner',
    campus_life: 'Properties & Site Photos',
    stats_banner: 'Project Tour & Location',
    enquiry_banner: 'Book a Site Visit / CTA Banner',
  },
  pharmacy: {
    hero_campus: 'Hero / Storefront',
    classroom: 'Products, Counter & Care',
    admissions: 'Order & Refill Banner',
    campus_life: 'Store & Product Photos',
    stats_banner: 'Store Tour & Delivery',
    enquiry_banner: 'Upload Prescription / CTA Banner',
  },
  pathology: {
    hero_campus: 'Hero / Lab & Reception',
    classroom: 'Tests, Equipment & Reports',
    admissions: 'Book a Test Banner',
    campus_life: 'Lab & Facilities Photos',
    stats_banner: 'Lab Tour & Collection',
    enquiry_banner: 'Home Collection / CTA Banner',
  },
  tax: {
    hero_campus: 'Hero / Office & Team',
    classroom: 'Services, Expertise & Cases',
    admissions: 'Consultation Banner',
    campus_life: 'Clients, Cases & Reviews',
    stats_banner: 'Firm Tour & Credentials',
    enquiry_banner: 'Book a Consultation / CTA Banner',
  },
  gym: {
    hero_campus: 'Hero / Training Floor',
    classroom: 'Trainers, Classes & Equipment',
    admissions: 'Free Trial Banner',
    campus_life: 'Members & Transformations',
    stats_banner: 'Gym Tour & Facilities',
    enquiry_banner: 'Join Now / Free Trial CTA',
  },
  hospital: {
    hero_campus: 'Hero / Hospital Building',
    classroom: 'Departments, Wards & Doctors',
    admissions: 'Appointment Banner',
    campus_life: 'Doctors & Facilities Photos',
    stats_banner: 'Facilities Tour & ICU',
    enquiry_banner: 'Book Appointment / CTA Banner',
  },
  it_consultancy: {
    hero_campus: 'Hero / Office & Team',
    classroom: 'Services, Stack & Case Studies',
    admissions: 'Discovery Call Banner',
    campus_life: 'Work, Clients & Results',
    stats_banner: 'Firm Tour & Credentials',
    enquiry_banner: 'Book a Discovery Call / CTA Banner',
  },
  factory: {
    hero_campus: 'Hero / Works or Production Line',
    classroom: 'Catalogue, Process & Testing',
    admissions: 'Bulk Quote Banner',
    campus_life: 'Factory Floor & Dispatch Photos',
    stats_banner: 'Works Tour & Certifications',
    enquiry_banner: 'Request a Quote / CTA Banner',
  },
  local_service: {
    hero_campus: 'Hero / Studio or Storefront',
    classroom: 'Services, Rates & Menu',
    admissions: 'Booking & Offer Banner',
    campus_life: 'Work, Team & Client Photos',
    stats_banner: 'Studio Tour & Facilities',
    enquiry_banner: 'Book a Slot / CTA Banner',
  },
  pg: {
    hero_campus: 'Hero / Room or Building',
    classroom: 'Rooms & Study Corners',
    admissions: 'Visit & Booking Banner',
    campus_life: 'Common Areas & Dining',
    stats_banner: 'PG Tour & Facilities',
    enquiry_banner: 'Book a Visit / CTA Banner',
  },
  food: {
    hero_campus: 'Hero / Thali or Kitchen',
    classroom: 'Menu & Meal Photos',
    admissions: 'Order & Plan Banner',
    campus_life: 'Kitchen, Packing & Delivery',
    stats_banner: 'Kitchen Tour & Hygiene',
    enquiry_banner: 'Start a Meal Plan / CTA Banner',
  },
  professional: {
    hero_campus: 'Hero / Site or Shop Front',
    classroom: 'Packages, Process & Handover',
    admissions: 'Consultation Banner',
    campus_life: 'Projects, Team & Site Photos',
    stats_banner: 'Practice Tour & Credentials',
    enquiry_banner: 'Free Consultation / CTA Banner',
  },
  local: {
    hero_campus: 'Hero / Storefront or Team',
    classroom: 'Services, Packages & Pricing',
    admissions: 'Booking & Offer Banner',
    campus_life: 'Work, Staff & Customer Photos',
    stats_banner: 'Business Tour & Facilities',
    enquiry_banner: 'Book or Enquire / CTA Banner',
  },
};

const SCHOOL_DEFAULTS = {
  hero_campus: '/images/hero-campus.jpg',
  classroom: '/images/classroom.jpg',
  admissions: '/images/admissions.jpg',
  campus_life: '/images/campus-life.jpg',
  stats_banner: '/images/stats-banner.jpg',
  enquiry_banner: '/images/enquiry-banner.jpg',
};

const RECOMMENDED = {
  hero_campus: '1600 × 900 px (Landscape)',
  classroom: '1200 × 800 px (Landscape)',
  admissions: '1200 × 800 px (Landscape)',
  campus_life: '1200 × 800 px (Landscape)',
  stats_banner: '1400 × 800 px (Landscape)',
  enquiry_banner: '1400 × 800 px (Landscape)',
};

// Where each slot actually renders — school wording vs business wording.
const EDU_USED_IN = {
  hero_campus: 'Home hero & inner page headers',
  classroom: 'Academics / programmes section',
  admissions: 'Admissions banner & CTA',
  campus_life: 'Campus life & gallery grid',
  stats_banner: 'Trust / stats band',
  enquiry_banner: 'Enquiry form & contact CTA',
};

const BIZ_USED_IN = {
  hero_campus: 'Home hero & inner page headers',
  classroom: 'Services / offerings section',
  admissions: 'Offer & booking banner',
  campus_life: 'Work, team & gallery grid',
  stats_banner: 'Trust / stats band',
  enquiry_banner: 'Enquiry form & contact CTA',
};

/** Category-aware slot metadata for the Edit Theme → Images tab. */
export function themeImageSlots(category, seed = '') {
  const id = String(category || 'school').toLowerCase();
  const labels = CATEGORY_LABELS[id] || SCHOOL_LABELS;
  const stock = id === 'school' ? SCHOOL_DEFAULTS : stockImageSlots(id, seed || id);
  const edu = ['school', 'coaching', 'university'].includes(id);
  const used = edu ? EDU_USED_IN : BIZ_USED_IN;
  return SLOT_KEYS.map((key) => ({
    key,
    label: labels[key] || SCHOOL_LABELS[key],
    usedIn: used[key],
    defaultUrl: stock[key] || SCHOOL_DEFAULTS[key],
    recommended: RECOMMENDED[key],
  }));
}

/**
 * Exact stock set the live theme renders right now. Mirrors the seed used by
 * <GenericThemeView> so the editor preview can never drift from the published
 * site, and a gym never previews school photos.
 */
export function getThemeStock(website) {
  const design = website?.theme_design || {};
  // The client's own industry wins: a gym stays a gym even on a borrowed theme.
  const category = String(
    website?.category || website?.business_category || website?.theme_category || 'school'
  ).toLowerCase();
  // Classic school layouts keep their curated campus photos; AI themes use the
  // mirrored stock set so previews match the published site exactly.
  const isAiTheme = Array.isArray(design.sections) && design.sections.length > 0;
  if (category === 'school' && !isAiTheme) return { ...SCHOOL_DEFAULTS };
  const seed = `${website?.theme_label || website?.theme_color || website?.brand_name || 'Your Institution'}#${
    design.image_variant || 0
  }`;
  return stockImageSlots(category, seed);
}


// Back-compat: the school slot list (also used by <img> fallbacks).
export const THEME_IMAGE_SLOTS = themeImageSlots('school');

export function getThemeImages(website) {
  const custom = website?.theme_images && typeof website.theme_images === 'object' ? website.theme_images : {};
  // AI-generated themes carry their own category-matched stock set.
  const design = website?.theme_design || {};
  const aiStock = Array.isArray(design.images) && design.images.length ? design.images : null;
  // Non-education sites still need industry photos, never the school defaults.
  const stock = getThemeStock(website);
  const slots = themeImageSlots(
    String(website?.category || website?.business_category || website?.theme_category || 'school')
  );
  const out = {};
  slots.forEach((slot, i) => {
    const raw = (custom[slot.key] || '').trim();
    if (raw) out[slot.key] = resolveMediaUrl(raw);
    else if (aiStock && aiStock[i]) out[slot.key] = aiStock[i];
    else out[slot.key] = stock[slot.key] || slot.defaultUrl;
  });
  return out;
}
