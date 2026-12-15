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
    copy_version: 6,
    eyebrow: 'AI website builder for every business',
    headline_prefix: 'Your website,',
    headline_highlight: 'live in one click.',
    headline_suffix: '',
    subtitle: 'AI pages · 40+ designs · your domain · one inbox',
    primary_cta: 'Start free',
    secondary_cta: 'See designs',
    // Three honest product facts, not an industry list.
    flow_pills: ['No code', '40+ designs', 'Live in 24h'],
    // Proof numbers under the hero CTAs.
    trust_stats: [
      { value: '11', label: 'Business categories' },
      { value: '40+', label: 'Design themes' },
      { value: '24h', label: 'Average go-live' },
    ],
    // Copy for the interactive one-click build console in the hero.
    one_click: {
      category_label: 'Pick your business',
      build_label: 'Build my website',
      briefing_label: 'Reading your brief',
      drafting_label: 'Writing your pages',
      ready_label: 'Your website is live',
      live_badge: 'Live',
      pages_label: 'AI writes 9 pages',
      replay_label: 'See it again',
    },
    trust_strip: [],
  },
  // Navbar links and the landing sections they point at. `false` hides both.
  nav_sections: {
    features: true,
    product: true,
    designs: true,
    pricing: true,
    faq: true,
    contact: true,
  },
  // Sub-blocks inside each landing section. `false` hides just that block.
  landing_blocks: {
    'features.header': true,
    'features.steps': true,
    'features.panel': true,
    'features.actions': true,
    'product.heading': true,
    'product.tabs': true,
    'product.detail': true,
    'product.visual': true,
    'product.footer': true,
    'designs.heading': true,
    'designs.industries': true,
    'designs.grid': true,
    'designs.note': true,
    'pricing.heading': true,
    'pricing.plans': true,
    'pricing.note': true,
    'faq.heading': true,
    'faq.items': true,
    'faq.cta': true,
    'contact.info': true,
    'contact.form': true,
  },
  // Slim bar above the header. `enabled: false` hides it without losing the copy.
  announce: {
    enabled: true,
    text: 'AI drafts nine pages, 40+ designs, your own domain — most sites go live in 24 hours.',
    cta_label: 'Start free',
  },
  // Live client proof strip. Items are resolved from /public/website-samples;
  // CMS rows here only supply the headline copy.
  proof: {
    eyebrow: 'Live on SmartWeb',
    heading: 'Real businesses, live right now.',
    subtitle: 'Every card below is a running website built on this platform. Open any of them.',
    fallback_label: 'Client website',
  },
  // Problem → outcome. Three rows, one per buyer objection.
  why: {
    eyebrow: 'Why SmartWeb',
    heading: 'Skip the project. Ship the site.',
    subtitle:
      'A website usually becomes a six-week project with three handoffs. SmartWeb removes the project and keeps the outcome.',
    items: [
      {
        icon: 'clock',
        pain: 'Quotes, timelines, invoices before a single page exists',
        outcome: 'Answer one brief and review drafted pages the same day.',
      },
      {
        icon: 'code',
        pain: 'Drag-and-drop builders still hand you a blank canvas',
        outcome: 'Nine pages written for your industry, ready to edit.',
      },
      {
        icon: 'inbox',
        pain: 'Enquiries scattered across phone, email and DMs',
        outcome: 'One inbox and one dashboard counts every lead.',
      },
    ],
  },
  // Six capability cards. `metric` is the short proof line on each card.
  bento: {
    eyebrow: 'The platform',
    heading: 'One login for the website and the business.',
    subtitle: 'The website is the front door. The dashboard behind it runs the day-to-day.',
    items: [
      {
        icon: 'sparkles',
        title: 'AI page drafts',
        desc: 'Hero, about, services, pricing, gallery, FAQ, contact — written, then yours to edit.',
        metric: '9 pages',
      },
      {
        icon: 'layout',
        title: 'Industry designs',
        desc: 'Colour, type and layout matched to your category before you change a word.',
        metric: '40+ designs',
      },
      {
        icon: 'phone',
        title: 'Edit from mobile',
        desc: 'Text, photos, services and FAQs save instantly from the phone in your pocket.',
        metric: 'No code',
      },
      {
        icon: 'globe',
        title: 'Domain and SSL',
        desc: 'Start on a free subdomain, then point your own domain at it with SSL included.',
        metric: 'SSL free',
      },
      {
        icon: 'inbox',
        title: 'Enquiry inbox',
        desc: 'Forms, call-back requests and bookings land in one queue with status tracking.',
        metric: 'One inbox',
      },
      {
        icon: 'receipt',
        title: 'Bookings and billing',
        desc: 'Appointments, invoices and numbered receipts without a second subscription.',
        metric: 'Built in',
      },
    ],
  },
  // Dashboard deep-dive. One tab per module; each tab is a real product area.
  product: {
    eyebrow: 'Inside the dashboard',
    heading: 'The site goes live. The work continues here.',
    subtitle: 'Switch between the modules that run the business — it is the same login.',
    tabs: [
      {
        key: 'inbox',
        label: 'Enquiries',
        title: 'Every lead in one queue',
        desc: 'Website forms, call-back requests and bookings arrive together with source and status.',
        points: ['Status tracking', 'Assign to staff', 'Export CSV'],
      },
      {
        key: 'website',
        label: 'Website',
        title: 'Pages, content and design',
        desc: 'Edit copy, swap photos, change the design and publish — the live site updates immediately.',
        points: ['Live editor', 'Per-page sections', 'Design switch'],
      },
      {
        key: 'billing',
        label: 'Billing',
        title: 'Plans, invoices and receipts',
        desc: 'Collect payments and issue numbered receipts from the same dashboard your enquiries land in.',
        points: ['Invoices', 'Numbered receipts', 'Dues tracking'],
      },
      {
        key: 'team',
        label: 'Team',
        title: 'Roles, not shared passwords',
        desc: 'Invite staff and scope exactly what each person can see and change.',
        points: ['Role based access', 'Staff invites', 'Audit trail'],
      },
    ],
  },
  // Industry grid — categories and counts come from the live catalog.
  industries: {
    eyebrow: 'Built for your industry',
    heading: 'A design language per business.',
    subtitle: 'Each category ships with its own themes, copy tone and page structure.',
    cta_label: 'Browse designs',
    note: 'New categories are added from the admin console — no deploy.',
  },
  // Comparison against the three real alternatives, kept generic on purpose.
  comparison: {
    eyebrow: 'Compare',
    heading: 'A different shape of project.',
    subtitle: 'The same outcome — a live website and a way to handle enquiries — without the handoffs.',
    columns: {
      smartweb: 'SmartWeb',
      diy: 'DIY builder',
      agency: 'Freelancer / agency',
    },
    rows: [
      { label: 'Time to first draft', smartweb: 'Same day', diy: 'Days of setup', agency: '1–3 weeks' },
      { label: 'Pages written for you', smartweb: 'Nine, industry specific', diy: 'You write everything', agency: 'Yes, after briefing' },
      { label: 'Design included', smartweb: '40+ themes', diy: 'Template you tune', agency: 'Custom, billed' },
      { label: 'Enquiry inbox', smartweb: 'Included', diy: 'Plugin or third party', agency: 'Separate quote' },
      { label: 'Editing later', smartweb: 'From your phone', diy: 'You, in the builder', agency: 'Back to the agency' },
      { label: 'Ongoing cost', smartweb: 'One monthly plan', diy: 'Subscription + plugins', agency: 'Monthly retainer' },
    ],
  },
  // Integrations + platform trust. Two columns of one section.
  integrations: {
    eyebrow: 'Connects to what you already use',
    heading: 'No rip and replace.',
    subtitle: 'Keep the tools your team runs today — the website plugs into them.',
    items: [
      { name: 'Payments', desc: 'Collect online for fees, invoices and bookings.' },
      { name: 'WhatsApp', desc: 'Enquiry alerts where your team already replies.' },
      { name: 'Email / SMTP', desc: 'Send from your own domain and mailbox.' },
      { name: 'Google', desc: 'Maps, reviews and search indexing for the public site.' },
      { name: 'CSV export', desc: 'Take enquiries, records or invoices out at any time.' },
      { name: 'Custom domain', desc: 'Point a domain you already own — SSL included.' },
    ],
  },
  trust: {
    eyebrow: 'Trust and security',
    heading: 'Your data stays yours.',
    subtitle: 'Multi-tenant by design: every record is scoped to exactly one business.',
    items: [
      { title: 'Tenant isolation', desc: 'Every query is scoped to your business — no cross-account reads.' },
      { title: 'Role based access', desc: 'Permissions are checked on the server, not just hidden in the UI.' },
      { title: 'Free SSL', desc: 'HTTPS on your domain from the first day.' },
      { title: 'Backups', desc: 'Scheduled database and file backups with restore.' },
    ],
  },
  final_cta: {
    eyebrow: 'Ready when you are',
    heading: 'Your website is one click away.',
    subtitle: 'Start free, review the AI draft, publish when it looks right.',
    primary_cta: 'Start free',
    secondary_cta: 'Talk to us',
  },
  // Footer link columns are CMS rows so new pages never need a deploy.
  site_footer: {
    tagline: 'AI websites, and the business dashboard behind them.',
    columns: [
      {
        title: 'Product',
        links: [
          { label: 'AI website builder', href: '#features' },
          { label: 'Design portfolio', href: '#designs' },
          { label: 'Pricing', href: '#pricing' },
          { label: 'Reviews', href: '#reviews' },
        ],
      },
      {
        title: 'Platform',
        links: [
          { label: 'Dashboard tour', href: '#product' },
          { label: 'Security and integrations', href: '#trust' },
          { label: 'Compare', href: '#compare' },
          { label: 'FAQ', href: '#faq' },
        ],
      },
      {
        title: 'Access',
        links: [
          { label: 'Client login', href: '/login' },
          { label: 'Start free', href: '/login?mode=register&plan=free' },
          { label: 'Book a demo', href: '#contact' },
        ],
      },
    ],
    note: 'Prices in INR. Plans and limits are enforced in the product, not just on this page.',
  },
  sticky_cta: {
    primary_label: 'Start free',
    secondary_label: 'Book a demo',
  },
  features: {
    eyebrow: 'The platform',
    heading: 'Live in 4 steps.',
    subtitle: 'No code · no developer · no separate host',
    steps: [
      {
        emoji: '📝',
        badge: 'STEP 1',
        title: 'Business details',
        desc: 'Name · services · contact',
        detail: 'Answer a short brief once. Name, category, services, contact and the tone you want.',
        points: ['Category-aware questions', 'Nothing to install', 'Two minutes'],
      },
      {
        emoji: '✨',
        badge: 'AI',
        title: 'AI writes pages',
        desc: 'Hero · about · services · FAQ',
        detail: 'Nine finished pages are drafted from your brief, written for your industry and ready to edit.',
        points: ['Nine pages drafted', 'Industry copy', 'Editable on mobile'],
      },
      {
        emoji: '🎨',
        badge: 'DESIGN',
        title: 'Pick a design',
        desc: 'Theme · domain · publish',
        detail: 'Choose from 40+ designs, connect your own domain with free SSL and publish in one click.',
        points: ['40+ designs', 'Own domain + SSL', 'One-click publish'],
      },
      {
        emoji: '📥',
        badge: 'LIVE',
        title: 'Enquiries land here',
        desc: 'One dashboard',
        detail: 'Every enquiry from the site lands in one inbox, so nothing is lost across phone, email or chat.',
        points: ['One enquiry inbox', 'Live notifications', 'Exportable records'],
      },
    ],
    // What the platform guarantees on every plan.
    guarantees: [
      { title: 'No code, ever', desc: 'Everything is edited from your dashboard.' },
      { title: 'Your own domain', desc: 'Free subdomain, or connect yours with SSL.' },
      { title: 'Live in 24 hours', desc: 'AI drafts in minutes, most sites publish same day.' },
      { title: 'One inbox', desc: 'Every enquiry lands in a single dashboard.' },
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

// Admin catalog for the blocks toggled under `landing_blocks`.
export const LANDING_BLOCKS = [
  {
    section: 'features',
    label: 'Platform',
    items: [
      { key: 'features.header', label: 'Heading & subtitle' },
      { key: 'features.steps', label: '4-step timeline' },
      { key: 'features.panel', label: 'Interactive preview panel' },
      { key: 'features.actions', label: 'CTA row (Start free / See live websites)' },
    ],
  },
  {
    section: 'product',
    label: 'Dashboard',
    items: [
      { key: 'product.heading', label: 'Heading & subtitle' },
      { key: 'product.tabs', label: 'Module tabs' },
      { key: 'product.detail', label: 'Tab copy & bullet points' },
      { key: 'product.visual', label: 'Dashboard mockup' },
      { key: 'product.footer', label: 'Bottom note' },
    ],
  },
  {
    section: 'designs',
    label: 'Designs',
    items: [
      { key: 'designs.heading', label: 'Heading & CTA button' },
      { key: 'designs.industries', label: 'Industry chips' },
      { key: 'designs.grid', label: 'Design cards grid' },
      { key: 'designs.note', label: 'Bottom note' },
    ],
  },
  {
    section: 'pricing',
    label: 'Pricing',
    items: [
      { key: 'pricing.heading', label: 'Heading & subtitle' },
      { key: 'pricing.plans', label: 'Plan cards' },
      { key: 'pricing.note', label: 'Bottom note' },
    ],
  },
  {
    section: 'faq',
    label: 'FAQs',
    items: [
      { key: 'faq.heading', label: 'Heading & subtitle' },
      { key: 'faq.items', label: 'Question list' },
      { key: 'faq.cta', label: 'Still have a question box' },
    ],
  },
  {
    section: 'contact',
    label: 'Contact',
    items: [
      { key: 'contact.info', label: 'Left info panel' },
      { key: 'contact.form', label: 'Demo form' },
    ],
  },
];

export function mergeSaasSiteContent(saved) {
  const base = JSON.parse(JSON.stringify(DEFAULT_SAAS_SITE_CONTENT));
  if (!saved || typeof saved !== 'object') return base;
  // A payload written before the current copy version still describes the old
  // (ERP) marketing copy. Keep the CMS-owned fields but never let stale copy win.
  const savedVersion = Number(saved?.home?.copy_version || 0);
  const STALE_SECTIONS = [
    'home',
    'features',
    'faqs',
    'pricing',
    'websites',
    // Sections added by the mobile-first /site redesign: pure marketing copy,
    // so an older saved row must fall back to the shipped defaults.
    'announce',
    'proof',
    'why',
    'bento',
    'product',
    'industries',
    'comparison',
    'integrations',
    'trust',
    'final_cta',
    'site_footer',
    'sticky_cta',
  ];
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
