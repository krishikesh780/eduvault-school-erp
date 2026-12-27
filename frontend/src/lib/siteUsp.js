// "What makes you the obvious choice?" — the one question that turns a generic
// AI build into a website with a point of view. One short list per vertical;
// the studio lets a client pick up to two and add their own.
import { siteCopy } from './siteCategoryCopy';

export const SITE_USP = {
  school: [
    'Board results',
    'STEM & robotics lab',
    'Sports academy',
    'Small class sizes',
    'Values & discipline',
    'Safe transport',
  ],
  coaching: [
    'Top AIR mentors',
    'Small batches',
    'Daily doubt desk',
    'Ranked mock tests',
    'Scholarships',
    'Parent progress reports',
  ],
  university: [
    'Placement record',
    'Research labs',
    'Industry internships',
    'Global exchange',
    'Scholarships',
    'Modern campus',
  ],
  digital_marketing: [
    'Performance marketing',
    'SEO & content',
    'Proven case studies',
    'Senior-only team',
    'No lock-in contracts',
    'Transparent reporting',
  ],
  real_estate: [
    'RERA-verified projects',
    'Legal title checks',
    'Ready-to-move homes',
    'Loan assistance',
    'Site visit in 24 hours',
    'Resale advisory',
  ],
  pharmacy: [
    'Genuine medicines',
    'Same-day delivery',
    'Refill reminders',
    'Registered pharmacists',
    'Prescription upload',
    'GST invoices',
  ],
  pathology: [
    'NABL accredited',
    'Home sample collection',
    'Reports in 6 hours',
    'Doctor-reviewed reports',
    'Report on WhatsApp',
    'Full body packages',
  ],
  tax: [
    'CA / CPA reviewed',
    'Fixed upfront fees',
    'ITR + GST in one place',
    'Notice handling',
    'Year-round support',
    'PAN India, online',
  ],
  it_consultancy: [
    'Fixed-scope discovery',
    'Weekly demos',
    'Cloud & DevOps',
    'Senior-only engineers',
    'Written documentation',
    'Post-launch support',
  ],
  gym: [
    'Certified coaches',
    'Strength-first floor',
    'Personal training',
    'Body composition scans',
    'Small group classes',
    'No joining fee',
  ],
  hospital: [
    '24x7 emergency',
    'Cashless insurance',
    'Same-day appointments',
    'Experienced consultants',
    'In-house diagnostics',
    'NABH accredited',
  ],
  factory: [
    'ISO process',
    'In-house inspection',
    'Bulk MOQ pricing',
    'Drawing-based quotes',
    'Dispatch across India',
    'Factory visits',
  ],
  local_service: [
    'Published rate card',
    'Date and time slots',
    'Same artist or technician',
    'WhatsApp confirmation',
    'Walk-in welcome',
    'Recent work gallery',
  ],
  pg: [
    'Listed monthly rent',
    'Meals included',
    'Warden on site',
    'Room visits',
    'Wi-Fi and laundry',
    'Parent visiting hours',
  ],
  food: [
    'Pure veg kitchen',
    'Weekly menu',
    'Lunch and dinner plans',
    'Sector delivery',
    'Pause on WhatsApp',
    'Office catering',
  ],
  professional: [
    'Free consultation',
    'Written packages',
    'Project photos',
    'Named callback',
    'Site measurement',
    'Handover checklist',
  ],
  local: [
    'Same-day service',
    'Upfront pricing',
    'Home visits',
    'Trained in-house team',
    'Service guarantee',
    'Family-run business',
  ],
};

// Used when a Super Admin adds a vertical we have no hand-written list for.
export const GENERIC_USP = [
  'Trusted locally',
  'Same-day service',
  'Transparent pricing',
  'Experienced team',
  'After-sales support',
  'Easy online booking',
];

/** USP chips for one vertical (never empty — falls back to the generic set). */
export function siteUspOptions(category) {
  const id = String(category || '').toLowerCase();
  const own = SITE_USP[id];
  if (own && own.length) return own;
  return GENERIC_USP;
}

/** Subject wording for the question ("your school", "your gym"). */
export function siteUspSubject(category) {
  const copy = siteCopy(category);
  return `your ${String(copy.entity || 'business').toLowerCase()}`;
}
