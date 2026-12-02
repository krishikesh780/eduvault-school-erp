import { resolveMediaUrl } from '../api/client';

export const THEME_IMAGE_SLOTS = [
  {
    key: 'hero_campus',
    label: 'Main Hero / Campus Building',
    usedIn: 'Themes 1, 2, 3, 4 · Hero Banner & Campus Showcase',
    defaultUrl: '/images/hero-campus.jpg',
    recommended: '1600 × 900 px (Landscape)',
  },
  {
    key: 'classroom',
    label: 'Smart Classrooms & Academics',
    usedIn: 'Themes 1, 2, 3, 4 · Academics, Labs & Events',
    defaultUrl: '/images/classroom.jpg',
    recommended: '1200 × 800 px (Landscape)',
  },
  {
    key: 'admissions',
    label: 'Admissions & Students Banner',
    usedIn: 'Themes 1, 2, 4 · Admissions Section & Student Cards',
    defaultUrl: '/images/admissions.jpg',
    recommended: '1200 × 800 px (Landscape)',
  },
  {
    key: 'campus_life',
    label: 'Campus Life & Cultural Events',
    usedIn: 'Themes 1, 2, 3 · Activities, Sports & Events',
    defaultUrl: '/images/campus-life.jpg',
    recommended: '1200 × 800 px (Landscape)',
  },
  {
    key: 'stats_banner',
    label: 'Campus Tour & Academic Block',
    usedIn: 'Themes 1, 2, 4 · Campus Tour & Infrastructure',
    defaultUrl: '/images/stats-banner.jpg',
    recommended: '1400 × 800 px (Landscape)',
  },
  {
    key: 'enquiry_banner',
    label: 'Admission Enquiry / CTA Banner',
    usedIn: 'Themes 1, 2, 4 · Enquiry & Footer Highlight',
    defaultUrl: '/images/enquiry-banner.jpg',
    recommended: '1400 × 800 px (Landscape)',
  },
];

export function getThemeImages(website) {
  const custom = website?.theme_images && typeof website.theme_images === 'object' ? website.theme_images : {};
  // AI-generated themes carry their own category-matched stock set.
  const design = website?.theme_design || {};
  const aiStock = Array.isArray(design.images) && design.images.length
    ? design.images
    : null;
  const out = {};
  THEME_IMAGE_SLOTS.forEach((slot, i) => {
    const raw = (custom[slot.key] || '').trim();
    if (raw) out[slot.key] = resolveMediaUrl(raw);
    else if (aiStock && aiStock[i]) out[slot.key] = aiStock[i];
    else out[slot.key] = slot.defaultUrl;
  });
  return out;
}
