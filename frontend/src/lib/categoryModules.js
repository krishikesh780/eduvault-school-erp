// Sidebar-module relevance per business category.
// Module keys are the global catalog (`/features`), but which modules a client
// actually needs — and what they are called — depends on its category. The
// matrix itself lives in the DB (`website_categories.config_json`, exposed via
// `/public/catalog`); the constants below are only the offline fallback.
import { siteCopy } from './siteCategoryCopy';
import { byKey, catalogSnapshot, groupsFor, moduleKeysFor } from './catalog';

// Keys that every category can use.
const BASE = ['overview', 'website', 'notices', 'inquiries'];

const MATRIX = {
  school: ['admissions', 'students', 'attendance', 'fees', 'automation', ...BASE],
  coaching: ['admissions', 'students', 'attendance', 'fees', 'automation', ...BASE],
  university: ['admissions', 'students', 'fees', ...BASE],
  gym: ['students', 'attendance', 'fees', ...BASE],
  hospital: ['admissions', 'fees', ...BASE],
  tax: ['fees', ...BASE],
  digital_marketing: [...BASE],
  real_estate: [...BASE],
  it_consultancy: [...BASE],
  local: [...BASE],
  pharmacy: ['inventory', 'purchases', 'sales', 'catalog', ...BASE],
  pathology: [...BASE],
};

const LABELS = {};
const GROUPS = {};

/** Global module keys that are relevant for a business category. */
export function categoryModuleKeys(category) {
  const id = String(category || 'school').toLowerCase();
  const row = byKey(catalogSnapshot(), id);
  if (row) return moduleKeysFor(catalogSnapshot(), id);
  return MATRIX[id] || MATRIX.school;
}

/** Rebundle the global module catalog into a category-scoped list. */
export function categoryModules(category, modules = []) {
  const id = String(category || 'school').toLowerCase();
  const copy = siteCopy(id);
  const entity = copy.entity.toLowerCase();
  const snapshot = catalogSnapshot();
  const row = byKey(snapshot, id);
  const keys = categoryModuleKeys(id);
  const labels = row?.module_labels || LABELS[id] || {};
  const groups = row ? groupsFor(snapshot, id) : GROUPS[id] || {};
  const description = {
    overview: `Live ${entity} overview — ${copy.admissions.toLowerCase()} enquiries, billing and website activity.`,
    admissions: `${copy.admissions} pipeline — walk-ins, follow-ups and 1-click conversion.`,
    students: `${copy.audience} directory with profiles, CSV export and live notices.`,
    attendance: id === 'gym' ? 'Class-wise attendance register with bulk marking.' : 'Class-wise daily attendance register with bulk marking.',
    fees: id === 'gym' ? 'Membership billing, receipts and installment collection.' : 'Fee register, receipts and installment collection.',
    automation: 'Automated payment reminders over email and WhatsApp.',
    inventory: 'Medicine stock with batch numbers, expiry and low-stock alerts.',
    purchases: 'Supplier bills — upload a PDF, review the extracted rows, save.',
    sales: 'Counter sales bills that draw stock down from the chosen batch.',
    catalog: 'Publish a draft price list to your website and share it as a QR code.',
    website: `AI website builder — pick a theme, generate every ${entity} page in 1 click.`,
    notices: `Publish updates, offers & announcements to the ${entity} website.`,
    inquiries: `${copy.admissions} inbox — every lead from the public website, with 1-click convert.`,
  };
  const ordered = [
    ...keys.map((k) => modules.find((m) => m.module_key === k)).filter(Boolean),
    // Any extra DB module the platform adds later still shows for unknown categories.
    ...modules.filter((m) => !keys.includes(m.module_key) && !MATRIX.school.includes(m.module_key)),
  ];
  return ordered.map((m) => ({
    ...m,
    label: labels[m.module_key] || m.label,
    group_label: groups[m.module_key] || (copy.edu ? m.group_label : 'Business'),
    description: description[m.module_key] || m.description,
  }));
}

/** Recommended modules for this category: platform defaults + core modules. */
export function categoryRecommendedKeys(category, modules = []) {
  return categoryModules(category, modules)
    .filter((m) => m.default_enabled || m.is_core)
    .map((m) => m.module_key);
}
