export const DEFAULT_SAAS_SITE_CONTENT = {
  brand: {
    name: 'SmartWeb',
    powered_by: 'by SELECTION AIM',
    footer_powered_by: 'Powered by SELECTION AIM',
    theme: '#EE6330',
  },
  home: {
    // Bump when the shipped marketing copy changes: stored rows below this
    // version have their copy refreshed on read (see website.py _merge_saas_content).
    copy_version: 3,
    headline_prefix: 'Your website,',
    headline_highlight: 'live in one click.',
    headline_suffix: '',
    subtitle: 'AI pages · 40+ designs · your domain · one inbox',
    primary_cta: 'Start free',
    secondary_cta: 'See designs',
    // Three honest product facts, not an industry list.
    flow_pills: ['No code', '40+ designs', 'Live in 24h'],
    trust_strip: [],
  },
  features: {
    heading: 'Live in 4 steps.',
    subtitle: 'No code · no developer · no separate host',
    steps: [
      { emoji: '📝', badge: 'STEP 1', title: 'Business details', desc: 'Name · services · contact' },
      { emoji: '✨', badge: 'AI', title: 'AI writes pages', desc: 'Hero · about · services · FAQ' },
      { emoji: '🎨', badge: 'DESIGN', title: 'Pick a design', desc: 'Theme · domain · publish' },
      { emoji: '📥', badge: 'LIVE', title: 'Enquiries land here', desc: 'One dashboard' },
    ],
  },
  websites: {
    eyebrow: 'Design Portfolio',
    heading: 'Designs for every business.',
    cta_label: 'Get my website',
    themes: [
      { id: 'emerald', name: 'Theme 1', board: 'CBSE', swatch: '#00703c', image: '/samples/school-emerald.png' },
      { id: 'crimson', name: 'Theme 2', board: 'ICSE', swatch: '#9b0c29', image: '/samples/school-crimson.png' },
      { id: 'royal', name: 'Theme 3', board: 'CBSE', swatch: '#0d2d52', image: '/samples/school-royal.png' },
      { id: 'indigo', name: 'Theme 4', board: 'IB', swatch: '#0b3c63', image: '/samples/school-indigo.png' },
    ],
  },
  pricing: {
    eyebrow: 'Pricing',
    heading: 'Simple, enforced plans.',
    subtitle: 'Every limit enforced, not just listed.',
    cta_label: 'Talk to us',
    cta_custom_label: 'Talk to us',
    note: 'All plans include a website, a free subdomain and ongoing support.',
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
      'Real feedback from agencies, clinics, gyms and professional practices running their website on SmartWeb.',
    items: [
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
          'Patients book online and the front desk sees every enquiry in one place. Setup took a single afternoon.',
      },
      {
        name: 'Studio Owner',
        role: 'Founder',
        meta: 'Design Studio · Pune',
        rating: 5,
        quote:
          'I picked a design, edited the text from my phone and published the same day. No developer, no monthly invoices.',
      },
    ],
  },
  faqs: {
    eyebrow: 'Questions & Answers',
    heading: 'Frequently Asked Questions',
    subtitle: 'Quick answers before you start.',
    items: [
      {
        question: 'What exactly do I get?',
        answer:
          'A full business website, 40+ designs, your own domain and every enquiry in one dashboard.',
      },
      {
        question: 'How fast can my website go live?',
        answer: 'AI drafts every page in minutes and most sites publish within 24 hours.',
      },
      {
        question: 'Can I use my own domain name?',
        answer: 'Yes — start on a free subdomain or connect your own domain with free SSL.',
      },
      {
        question: 'Who edits the website later?',
        answer: 'You do, from your dashboard — text, photos, services and FAQs save instantly.',
      },
      {
        question: 'What does the free plan include?',
        answer: 'One design, the AI website build and the theme editor; Starter adds the enquiry inbox.',
      },
      {
        question: 'Do I need a developer or designer?',
        answer: 'No — pick a category, answer a short brief, and review what AI drafted.',
      },
    ],
  },
  contact: {
    eyebrow: 'Talk to us',
    heading: 'Launch your website.',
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
  // A payload written before the current copy version still describes the old
  // (ERP) marketing copy. Keep the CMS-owned fields but never let stale copy win.
  const savedVersion = Number(saved?.home?.copy_version || 0);
  const STALE_SECTIONS = ['home', 'features', 'faqs', 'pricing', 'websites'];
  Object.keys(base).forEach((sec) => {
    if (!saved[sec] || typeof saved[sec] !== 'object') return;
    if (savedVersion < Number(base.home.copy_version || 1) && STALE_SECTIONS.includes(sec)) {
      base[sec] = { ...base[sec] };
      return;
    }
    base[sec] = { ...base[sec], ...saved[sec] };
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
