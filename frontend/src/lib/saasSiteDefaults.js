export const DEFAULT_SAAS_SITE_CONTENT = {
  brand: {
    name: 'SmartWeb',
    powered_by: 'by SELECTION AIM',
    footer_powered_by: 'Powered by SELECTION AIM',
    theme: '#EE6330',
  },
  home: {
    headline_prefix: 'One platform for',
    headline_highlight: 'every business',
    headline_suffix: 'and every role.',
    subtitle:
      'SmartWeb builds and runs your website, enquiries, staff, billing and reporting — for schools, coaching centres, universities, agencies, real estate, pharmacies, labs, hospitals, gyms and tax firms. One login, every category.',
    primary_cta: 'Request Free Demo',
    secondary_cta: 'See 40+ Live Designs',
    flow_pills: ['🏫 School', '🎯 Coaching', '🏥 Hospital', '⚖️ Tax', '🏋️ Gym', '🌐 Website'],
    trust_strip: [
      { badge: 'CBSE', name: 'Delhi Public International Academy' },
      { badge: 'ICSE', name: "St. Xavier's Global School" },
      { badge: 'IB', name: 'Greenwood International Academy' },
      { badge: 'K–12', name: 'State & Public Board Campuses' },
    ],
  },
  features: {
    heading: 'One Platform. Every Business Category.',
    subtitle:
      'Pick your category and SmartWeb ships the website, the enquiry pipeline and the operations dashboard that industry actually needs — no custom code, no separate vendor.',
    steps: [
      { emoji: '🎯', badge: 'STEP 1', title: 'Pick Your Category', desc: '10 industries ready' },
      { emoji: '🌐', badge: 'AI', title: 'Website Draft', desc: 'Full pages in minutes' },
      { emoji: '🧾', badge: 'LIVE', title: 'Enquiries', desc: 'Pipeline + follow-up' },
      { emoji: '👥', badge: 'ROLES', title: 'Team & Billing', desc: 'Permissions + reports' },
    ],
    campus_cards: [
      { image: '/stock/pexels-6129242.webp', emoji: '🧾', title: 'Enquiry Desk', tag: 'Lead → Client' },
      { image: '/stock/pexels-6476192.webp', emoji: '👥', title: 'Team Workspace', tag: 'Roles & permissions' },
      { image: '/stock/pexels-12903168.webp', emoji: '🌐', title: 'Managed Website', tag: 'Domain + hosting' },
    ],
  },
  websites: {
    eyebrow: 'Managed Websites for Every Industry',
    heading: 'Website designs for every business category',
    cta_label: 'Request Website Setup',
    themes: [
      { id: 'emerald', name: 'Theme 1', board: 'CBSE', swatch: '#00703c', image: '/samples/school-emerald.png' },
      { id: 'crimson', name: 'Theme 2', board: 'ICSE', swatch: '#9b0c29', image: '/samples/school-crimson.png' },
      { id: 'royal', name: 'Theme 3', board: 'CBSE', swatch: '#0d2d52', image: '/samples/school-royal.png' },
      { id: 'indigo', name: 'Theme 4', board: 'IB', swatch: '#0b3c63', image: '/samples/school-indigo.png' },
    ],
  },
  pricing: {
    eyebrow: 'Pricing',
    heading: 'Plans that scale with your website',
    subtitle:
      'Theme limits, automation and plugins — every entitlement is enforced, not just listed.',
    cta_label: 'Book a demo',
    cta_custom_label: 'Talk to us',
    note: 'All plans include a managed website, free subdomain and ongoing support.',
  },
  // Design Portfolio rendering controls (My Website → Portfolio tab).
  portfolio: {
    per_category: 4,
    order: 'curated',
    auto_all_max: 6,
    client_cap: 12,
  },
  live_demo: {
    eyebrow: 'Instant Experience',
    heading: 'Live Websites Built on SmartWeb',
    login_link_label: 'Client Login',
    portals: [],
  },
  testimonials: {
    eyebrow: 'Client Reviews',
    heading: 'What Business Owners Say',
    subtitle:
      'Real feedback from school owners, agency founders, clinic managers and gym operators running their business on SmartWeb.',
    items: [
      {
        name: 'Academic Head',
        role: 'Principal',
        meta: 'CBSE School · New Delhi',
        rating: 5,
        quote:
          'Admissions, attendance and fee receipts moved into one dashboard. Our office saves close to two hours every single day.',
      },
      {
        name: 'Agency Founder',
        role: 'Director',
        meta: 'Digital Agency · Bengaluru',
        rating: 5,
        quote:
          'Our agency site and enquiry pipeline went live the same week. Leads now land in one dashboard instead of five inboxes.',
      },
      {
        name: 'Clinic Manager',
        role: 'Administrator',
        meta: 'Multispeciality Clinic · Noida',
        rating: 5,
        quote:
          'Patients book appointments online and the front desk sees every enquiry in one place. Setup took a single afternoon.',
      },
    ],
  },
  faqs: {
    eyebrow: 'Questions & Answers',
    heading: 'Frequently Asked Questions',
    subtitle:
      'Everything businesses ask before moving their website and operations onto SmartWeb.',
    items: [
      {
        question: 'Which business categories are supported?',
        answer:
          'Schools, coaching, universities, digital marketing, real estate, pharmacy, pathology, tax & accounting, gyms and hospitals/clinics — each with four ready designs and category-specific copy.',
      },
      {
        question: 'How long does it take to launch our website?',
        answer:
          'Shared details are enough — AI drafts every page in minutes and the SmartWeb team publishes your site with a live link in 24–48 hours.',
      },
      {
        question: 'Can we use our own domain name?',
        answer:
          'Yes. You can use a free subdomain instantly or connect your own .com / .in / .edu.in domain with DNS verification and free SSL.',
      },
      {
        question: 'Is our business and customer data safe?',
        answer:
          'Every account gets an isolated tenant database with role-based access, so staff only see the modules allowed to them.',
      },
      {
        question: 'Does it work on mobile?',
        answer:
          'SmartWeb is fully responsive — your website, enquiries and dashboard work smoothly on any phone or tablet.',
      },
      {
        question: 'What is included in the subscription?',
        answer:
          'A managed website, enquiry pipeline, team roles and permissions, notices and reminders, reporting dashboards and ongoing support.',
      },
    ],
  },
  contact: {
    eyebrow: 'Powered by SELECTION AIM',
    heading: 'Launch Your Business Website with SmartWeb',
    form_title: 'Book a Free Demo',
    modal_heading: 'Grow Your Business',
    modal_highlight: 'With SmartWeb',
    modal_side_title: "Let's Build Your Website",
    modal_side_desc:
      'Tell us your category and we will draft your website, enquiry flow and dashboard with SELECTION AIM.',
    phone: '+91 97952 98080',
    address: 'Gurugram, Near Vatika Chowk, Haryana, India',
    emails: [
      'info@selectionaim.com',
      'enquiry@selectionaim.com',
      'support@selectionaim.com',
      'business@selectionaim.com',
      'careers@selectionaim.com',
    ],
    copyright_text: 'SmartWeb · Powered by SELECTION AIM.',
  },
};

export function mergeSaasSiteContent(saved) {
  const base = JSON.parse(JSON.stringify(DEFAULT_SAAS_SITE_CONTENT));
  if (!saved || typeof saved !== 'object') return base;
  Object.keys(base).forEach((sec) => {
    if (saved[sec] && typeof saved[sec] === 'object') {
      base[sec] = { ...base[sec], ...saved[sec] };
    }
  });
  return base;
}

/** Recursively swap the legacy / default brand token for the live brand name. */
export function replaceBrandDeep(value, brandName) {
  const name = String(brandName || '').trim() || 'SmartWeb';
  if (typeof value === 'string') {
    return value.split('EduVault').join(name).split('SmartWeb').join(name);
  }
  if (Array.isArray(value)) return value.map((v) => replaceBrandDeep(v, name));
  if (value && typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach((k) => {
      out[k] = replaceBrandDeep(value[k], name);
    });
    return out;
  }
  return value;
}
