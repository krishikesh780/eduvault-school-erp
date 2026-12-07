// One-line starter prompts per business category. Brand-new categories fall
// back to a label-driven prompt so the AI builder never asks school questions.
import { CATEGORY_LABEL } from './siteCategories';
import { siteCopy } from './siteCategoryCopy';

const PROMPTS = {
  school: [
    'Premium CBSE school with strong board results',
    'Modern school with STEM, robotics and sports',
    'Warm, traditional school with 25 years legacy',
  ],
  coaching: [
    'JEE & NEET coaching with top AIR mentors',
    'Small-batch coaching with daily doubt desk',
    'Foundation coaching for Class VIII–X',
  ],
  university: [
    'Modern university with strong placements',
    'Research-first campus with global tie-ups',
    'Affordable degree programmes with scholarships',
  ],
  digital_marketing: [
    'Performance marketing agency for D2C brands',
    'SEO and paid-ads studio with case studies',
    'Brand + content agency for growing businesses',
  ],
  real_estate: [
    'Premium residential projects with RERA clarity',
    'Property advisory with verified listings',
    'Commercial leasing and investment advisory',
  ],
  pharmacy: [
    'Neighbourhood pharmacy with home delivery',
    '24×7 chemist with genuine medicines',
    'Refill reminders and temperature-controlled delivery',
  ],
  pathology: [
    'NABL diagnostic lab with home collection',
    'Fast digital reports with doctor-reviewed results',
    'Full-body health checkup packages',
  ],
  tax: [
    'CPA firm for US tax and ITR filing',
    'Bookkeeping and payroll for small business',
    'Tax planning with a fixed-fee model',
  ],
  gym: [
    'Strength-first gym with certified coaches',
    'Small-group training studio with InBody scans',
    'Personal training with a nutrition plan',
  ],
  hospital: [
    'Multispeciality clinic with 24×7 OPD',
    'Specialist doctors and same-day appointments',
    'NABH-accredited hospital with cashless insurance',
  ],
};

/** Prompts that match the client's own category (never school copy by default). */
export function sitePrompts(category) {
  const id = String(category || '').toLowerCase();
  if (PROMPTS[id]) return PROMPTS[id];
  const c = siteCopy(id);
  const label = CATEGORY_LABEL[id] || c.entity;
  return [
    `${label} with a clear service menu and pricing`,
    `${c.entity} with testimonials and a lead form`,
    `${c.entity} with locations, timings and FAQs`,
  ];
}
