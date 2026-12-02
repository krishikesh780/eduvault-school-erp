import { sessionRange } from './session';
// Per-theme content controls (Super Admin → Client Control → Content).
// Stored on the school website as `theme_controls` and merged into every theme view.

export const NAV_DEFAULTS = [
  { id: 'home', label: 'HOME' },
  { id: 'about', label: 'ABOUT' },
  { id: 'academics', label: 'ACADEMICS' },
  { id: 'gallery', label: 'GALLERY' },
  { id: 'admissions', label: 'ADMISSIONS' },
  { id: 'contact', label: 'CONTACT' },
];

export const SECTION_LABELS = {
  header_bar: 'Top utility bar',
  hero: 'Hero banner',
  intro_block: 'Intro / about block',
  principal_message: "Principal's message block",
  campus_life: 'Campus Life cards',
  academics: 'Academics / Programs',
  notices: 'Latest campus updates',
  trusted_banner: 'Trusted by parents banner',
  campus_explore: 'Explore our campus block',
  labs: 'Interactive learning labs',
  achievers: 'Achievers / toppers grid',
  reviews: 'Parent & student reviews',
  faq: 'FAQ accordion',
  site_gallery: 'Photo gallery section',
  video_gallery: 'Video gallery section',
  admissions_banner: 'Admissions banner / CTA',
  admission_form: 'Admission enquiry form',
  about_page: 'About page content',
  contact_page: 'Contact details block',
  map: 'Campus map (embedded)',
  footer: 'Footer (all columns)',
  footer_quicklinks: 'Footer quick links',
  scroll_top: 'Scroll-to-top button',
};

export const LABEL_FIELDS = {
  campus_life_title: 'Campus Life heading',
  reviews_title: 'Reviews heading',
  academics_title: 'Academics heading',
  site_gallery_title: 'Gallery heading',
  notices_title: 'Updates heading',
  about_title: 'Intro heading',
};

/**
 * Every hardcoded theme label that Super Admin can override from Edit Theme.
 * `label: true` entries are stored in `theme_controls.labels`, the rest in `texts`.
 */
export const TEXT_CATALOG = [
  {
    group: 'Hero & buttons (all themes)',
    fields: [
      { key: 'badge_label', label: 'Top badge', def: 'Day & K-12 Campus' },
      { key: 'hero_kicker', label: 'Hero kicker', def: 'The School of Champions' },
      { key: 'hero_cta_primary', label: 'Primary button', def: `Apply for ${sessionRange()}` },
      { key: 'hero_cta_secondary', label: 'Secondary link', def: 'Read About Us' },
      { key: 'enquiry_form_title', label: 'Hero enquiry form title', def: 'Enquiry Now' },
      { key: 'admission_form_kicker', label: 'Hero form kicker', def: 'Admissions Open for' },
    ],
  },
  {
    group: 'Campus Life (Theme 1)',
    fields: [
      { key: 'campus_life_heading_1', label: 'Heading line 1', def: 'Campus' },
      { key: 'campus_life_heading_2', label: 'Heading line 2', def: 'Life' },
      { key: 'campus_life_intro', label: 'Intro line', def: 'Building a vibrant community of creative and accomplished learners ready for the world.' },
      { key: 'campus_card_1', label: 'Card 1 title', def: 'Community Events' },
      { key: 'campus_card_2', label: 'Card 2 title', def: 'Cultural Events' },
      { key: 'campus_card_3', label: 'Card 3 title', def: 'Sports Arena' },
    ],
  },
  {
    group: 'Banners & sections (all themes)',
    fields: [
      { key: 'trusted_title_1', label: 'Trusted banner line 1', def: 'TRUSTED BY PARENTS' },
      { key: 'trusted_title_2', label: 'Trusted banner line 2', def: 'NATIONWIDE' },
      { key: 'trusted_body', label: 'Trusted banner body', def: '' },
      { key: 'campus_explore_title', label: 'Explore campus heading', def: 'Explore Our Campus' },
      { key: 'labs_title', label: 'Labs heading', def: 'Interactive Learning' },
      { key: 'labs_sub', label: 'Labs subtitle', def: 'Hands-on learning across modern classrooms, STEM labs, sports, and creative studios.' },
      { key: 'sip_title', label: 'SIP programme heading', def: 'SCHOOL INTEGRATED PROGRAMME (SIP)' },
      { key: 'sip_sub', label: 'SIP subtitle', def: 'IIT-JEE | NEET | CUET | OLYMPIADS | BOARDS' },
      { key: 'achievers_title', label: 'Achievers heading', def: 'Achievement Highlights & Student Achievers' },
      { key: 'circular_label', label: 'Circular heading suffix', def: 'CIRCULAR' },
    ],
  },
  {
    group: 'Section headings',
    fields: [
      { key: 'academics_title', label: 'Academics heading', def: 'Academic Wings & Facilities', labelField: true },
      { key: 'reviews_title', label: 'Reviews heading', def: 'What Parents Say', labelField: true },
      { key: 'site_gallery_title', label: 'Gallery heading', def: 'Campus Life & Student Achievers', labelField: true },
      { key: 'notices_title', label: 'Updates heading', def: 'Latest Campus Updates', labelField: true },
      { key: 'academics_kicker', label: 'Academics kicker', def: 'Academics' },
      { key: 'academics_heading', label: 'Academics heading (alt)', def: 'Academic Wings & Facilities' },
      { key: 'academics_cta', label: 'Academics link', def: 'Explore Academics →' },
      { key: 'reviews_kicker', label: 'Reviews kicker', def: 'Feedback' },
      { key: 'reviews_heading', label: 'Reviews heading (alt)', def: 'What Parents Say' },
      { key: 'faq_title', label: 'FAQ heading', def: 'Frequently Asked Questions' },
      { key: 'programmes_title', label: 'Programmes heading (AI theme)', def: 'Programmes' },
      { key: 'principal_message_title', label: 'Principal message heading', def: "Principal's Message" },
    ],
  },
  {
    group: 'Header, CTA & utility',
    fields: [
      { key: 'btn_parent_login', label: 'Parent / portal login', def: 'Parent Login' },
      { key: 'btn_portal_login', label: 'Portal login (mobile)', def: 'Portal Login' },
      { key: 'btn_admission', label: 'Admission header link', def: 'Admission' },
      { key: 'btn_enquire_now', label: 'Enquire now button', def: 'Enquire Now' },
      { key: 'btn_apply_now', label: 'Apply now button', def: 'Apply now' },
      { key: 'btn_need_help', label: 'Floating help tab', def: 'Need Help!' },
      { key: 'btn_chat_us', label: 'WhatsApp chat pill', def: 'Chat with us' },
      { key: 'btn_submit_another', label: 'Submit another enquiry', def: 'Submit another enquiry' },
      { key: 'talk_to_us_title', label: 'Talk to us heading', def: 'Talk to us' },
      { key: 'demo_form_note', label: 'Demo preview note', def: 'Demo preview — form submission is disabled.' },
    ],
  },
  {
    group: 'Admission enquiry (all themes)',
    fields: [
      { key: 'form_name', label: 'Name field', def: 'Your Name *' },
      { key: 'form_phone', label: 'Phone field', def: 'Phone / Mobile Number *' },
      { key: 'form_inquiry', label: 'Inquiry field label', def: 'Your Inquiry' },
      { key: 'form_inquiry_placeholder', label: 'Inquiry placeholder', def: 'Class, session, fee structure or anything you want to ask…' },
      { key: 'btn_submit_inquiry', label: 'Submit inquiry button', def: 'Submit Inquiry' },
      { key: 'adm_intro', label: 'Admissions intro line', def: 'Share your details and our admissions desk will call you back.' },
      { key: 'contact_subtitle', label: 'Contact page subtitle', def: 'Reach out to our campus office for visits, admissions or general queries.' },
    ],
  },
  {
    group: 'Admission form labels',
    fields: [
      { key: 'form_student_name', label: 'Student name', def: 'Student Full Name *' },
      { key: 'form_class', label: 'Class field', def: 'Applying for Class *' },
      { key: 'form_dob', label: 'Date of birth', def: 'Date of Birth' },
      { key: 'form_gender', label: 'Gender', def: 'Gender' },
      { key: 'form_gender_male', label: 'Gender option 1', def: 'Male' },
      { key: 'form_gender_female', label: 'Gender option 2', def: 'Female' },
      { key: 'form_gender_other', label: 'Gender option 3', def: 'Other' },
      { key: 'form_parent_name', label: 'Parent name', def: 'Parent / Guardian Name *' },
      { key: 'form_mobile', label: 'Mobile / WhatsApp', def: 'Mobile / WhatsApp *' },
      { key: 'form_email', label: 'Email', def: 'Email' },
      { key: 'form_prev_school', label: 'Previous school', def: 'Previous School' },
      { key: 'form_address', label: 'Address', def: 'Address' },
      { key: 'form_parent_name_short', label: 'Parent name (short form)', def: 'Parent Name *' },
      { key: 'form_child_name', label: 'Child name', def: 'Child Name *' },
      { key: 'form_mobile_short', label: 'Mobile (short form)', def: 'Mobile No. *' },
      { key: 'form_grade_select', label: 'Select grade', def: 'Select Grade *' },
      { key: 'adm_success_note', label: 'Application success note', def: 'Our admissions office will contact you shortly.' },
      { key: 'adm_closed_note', label: 'Admissions closed note', def: 'Admissions are currently closed.' },
    ],
  },
  {
    group: 'Section extras',
    fields: [
      { key: 'welcome_kicker', label: '"Welcome to" kicker', def: 'WELCOME TO' },
      { key: 'principal_label', label: 'Principal label', def: 'Principal' },
      { key: 'vision_title', label: 'Vision heading', def: 'Vision' },
      { key: 'mission_title', label: 'Mission heading', def: 'Mission' },
      { key: 'mission_body', label: 'Mission body', def: 'Our school motto HIGHER STRONGER BRIGHTER inspires a lifelong quest for knowledge, discipline, and global readiness.' },
      { key: 'reviews_sub', label: 'Reviews subtitle', def: 'Real stories from our school community.' },
      { key: 'latest_notice_label', label: 'Latest notice label', def: 'Latest Notice' },
      { key: 'grades_label', label: 'Grades label', def: 'Grades' },
      { key: 'timings_label', label: 'School timings label', def: 'School Timings' },
      { key: 'board_label', label: 'Board label', def: 'Board' },
      { key: 'board_label_fallback', label: 'Board fallback value', def: 'CBSE' },
      { key: 'affiliation_label', label: 'Affiliation label', def: 'Affiliation No.' },
      { key: 'school_code_label', label: 'School code label', def: 'School Code' },
      { key: 'verified_label', label: 'Verified fallback', def: 'Verified' },
      { key: 'curriculum_page_title', label: 'Curriculum page title', def: 'Curriculum & Programs' },
      { key: 'academics_facilities_title', label: 'Academics page title (alt)', def: 'Academics & Facilities' },
      { key: 'online_admission_application', label: 'Admission application title', def: 'Online Admission Application' },
    ],
  },
  {
    group: 'Inner pages',
    fields: [
      { key: 'about_heading', label: 'About block heading', def: 'About Us' },
      { key: 'academics_page_title', label: 'Academics page title', def: 'Academics' },
      { key: 'admissions_page_kicker', label: 'Admissions page kicker', def: 'Admissions Open' },
      { key: 'admissions_page_title', label: 'Admissions form title', def: 'Online Admission Form' },
      { key: 'admissions_form_note', label: 'Admissions form note', def: '' },
    ],
  },
  {
    group: 'Buttons & status',
    fields: [
      { key: 'btn_submit_application', label: 'Admission submit button', def: 'Submit Application' },
      { key: 'btn_sending', label: 'Sending status text', def: 'Sending...' },
      { key: 'btn_send_message', label: 'Contact send button', def: 'Send Message' },
      { key: 'btn_view_all', label: 'View all link', def: 'View all' },
    ],
  },
  {
    group: 'Contact page',
    fields: [
      { key: 'contact_title', label: 'Contact card heading', def: 'Contact Campus' },
      { key: 'contact_form_title', label: 'Enquiry form heading', def: 'Send an Enquiry' },
    ],
  },
  {
    group: 'Footer',
    fields: [
      { key: 'footer_col1_title', label: 'Column 1 heading', def: 'Quick Links' },
      { key: 'footer_col2_title', label: 'Column 2 heading', def: 'Parent Section' },
      { key: 'footer_col3_title', label: 'Column 3 heading', def: 'Information' },
      { key: 'footer_badge', label: 'Footer badge', def: 'Award Winning School' },
      { key: 'footer_login_label', label: 'Portal link label', def: 'Parent Login' },
      { key: 'footer_admission_label', label: 'Admissions link label', def: 'Admission' },
      { key: 'footer_achievers_label', label: 'Achievers link label', def: 'Achievers & Alumni' },
      { key: 'footer_help_label', label: 'Helpdesk link label', def: 'Helpdesk' },
      { key: 'footer_rights', label: 'Copyright line', def: 'All rights reserved.' },
    ],
  },
];

const EMPTY = { sections: {}, labels: {}, texts: {}, nav: [], gallery_mode: 'grid', hidden_gallery: [] };

export function getThemeControls(w) {
  const raw = w?.theme_controls && typeof w.theme_controls === 'object' ? w.theme_controls : EMPTY;
  return {
    sections: raw.sections && typeof raw.sections === 'object' ? raw.sections : {},
    labels: raw.labels && typeof raw.labels === 'object' ? raw.labels : {},
    texts: raw.texts && typeof raw.texts === 'object' ? raw.texts : {},
    nav: Array.isArray(raw.nav) ? raw.nav : [],
    gallery_mode: raw.gallery_mode === 'plain' ? 'plain' : 'grid',
    hidden_gallery: Array.isArray(raw.hidden_gallery) ? raw.hidden_gallery : [],
  };
}

/** Any hardcoded theme text — override from Super Admin, else catalog default, else theme fallback. */
export function txt(controls, key, fallback = '') {
  const val = controls?.texts?.[key];
  if (val && String(val).trim()) return val;
  const def = textDefaults()[key];
  return (def && String(def).trim()) || fallback;
}

/** Section visibility — default ON unless Super Admin turned it off. */
export function sectionOn(controls, key) {
  const val = controls?.sections?.[key];
  return val === undefined ? true : Boolean(val);
}

export function sectionTitle(controls, key, fallback = '') {
  const val = controls?.labels?.[key];
  return (val && String(val).trim()) || fallback;
}

/** Merge custom nav labels/visibility/order with the theme's defaults. */
export function themeNav(controls, defaults = NAV_DEFAULTS, slugs = {}) {
  const custom = controls?.nav || [];
  const map = new Map(custom.map((r) => [r.id, r]));
  const ordered = [];
  custom.forEach((r) => {
    const base = defaults.find((d) => d.id === r.id);
    if (base) ordered.push({ ...base, label: r.label || base.label, visible: r.visible !== false });
  });
  defaults.forEach((d) => {
    if (!map.has(d.id)) ordered.push({ ...d, visible: true });
  });
  return ordered
    .filter((item) => item.visible !== false)
    .map((item) => ({ ...item, to: slugs[item.id] || '' }));
}

/** Filter gallery/achiever rows hidden from the theme by the Super Admin. */
export function visibleGallery(controls, rows) {
  const hidden = new Set((controls?.hidden_gallery || []).map(Number));
  return (Array.isArray(rows) ? rows : []).filter((_row, idx) => !hidden.has(idx));
}

/** Plain gallery = single-column list style (no masonry/categories). */
export function plainGallery(controls) {
  return controls?.gallery_mode === 'plain';
}

/** Every known text key with its built-in default (editor seeds inputs from this). */
export function textDefaults() {
  const out = {};
  TEXT_CATALOG.forEach((group) =>
    group.fields.forEach((f) => {
      if (!f.labelField) out[f.key] = f.def || '';
    })
  );
  return out;
}

/** Section-heading defaults (stored in `labels`, not `texts`). */
export function labelDefaults() {
  const out = {};
  TEXT_CATALOG.forEach((group) =>
    group.fields.forEach((f) => {
      if (f.labelField && f.def) out[f.key] = f.def;
    })
  );
  return out;
}

/** Resolved text map: saved override first, else the built-in default — never blank. */
export function resolveTexts(controls) {
  const saved = controls?.texts || {};
  const out = {};
  Object.entries(textDefaults()).forEach(([key, def]) => {
    const val = saved[key];
    out[key] = val && String(val).trim() ? val : def;
  });
  return out;
}

/** Text lookup that also falls back to the catalog default (no hardcoded drift). */
export function themeText(controls, key, fallback = '') {
  const val = controls?.texts?.[key];
  if (val && String(val).trim()) return val;
  const def = textDefaults()[key];
  return (def && String(def).trim()) || fallback;
}
