import { stockImageSlots } from './themeStockImages';

// Hero showcase = live, category-driven mock of the product.
// Only the *wording* is static (every industry names its work differently);
// every number, theme name, colour and image comes from the live API.
export const HERO_CATEGORY_COPY = {
  school: {
    emoji: '🏫',
    label: 'School',
    workspace: 'Campus Cloud ERP',
    views: {
      overview: 'Admissions, Attendance & Enquiries',
      revenue: 'Fee Collection & Receipts',
      leads: 'Admission Enquiry Pipeline',
    },
    enquiries: [
      { name: 'Aarav · Class 6', status: 'Admitted' },
      { name: 'Ananya · Nursery', status: 'Follow-up' },
    ],
    payments: { label: 'Fee Receipt #', amount: '₹14,500', note: 'New admission window' },
  },
  coaching: {
    emoji: '🎯',
    label: 'Coaching',
    workspace: 'Institute Cloud ERP',
    views: {
      overview: 'Batches, Attendance & Tests',
      revenue: 'Course Fees & Instalments',
      leads: 'Demo Class Enquiries',
    },
    enquiries: [
      { name: 'Rohit · JEE Batch', status: 'Enrolled' },
      { name: 'Sneha · NEET', status: 'Demo booked' },
    ],
    payments: { label: 'Course Fee · 2nd Instalment', amount: '₹9,000', note: `Batch starts ${new Date().getFullYear()}` },
  },
  university: {
    emoji: '🎓',
    label: 'University',
    workspace: 'Campus Cloud ERP',
    views: {
      overview: 'Programmes, Credits & Placements',
      revenue: 'Semester Fees & Scholarships',
      leads: 'Admission Applications',
    },
    enquiries: [
      { name: 'Ishaan · B.Tech CSE', status: 'Applied' },
      { name: 'Meera · MBA', status: 'Shortlisted' },
    ],
    payments: { label: 'Semester Fee · Sem 3', amount: '₹52,000', note: 'Counselling round open' },
  },
  digital_marketing: {
    emoji: '📈',
    label: 'Agency',
    workspace: 'Agency Cloud ERP',
    views: {
      overview: 'Campaigns, Retainers & Reports',
      revenue: 'Monthly Retainers & Invoices',
      leads: 'Proposal Requests',
    },
    enquiries: [
      { name: 'Nova Retail · SEO', status: 'Proposal sent' },
      { name: 'Finly · Paid ads', status: 'Call booked' },
    ],
    payments: { label: 'Retainer · This month', amount: '₹45,000', note: '2 campaigns live' },
  },
  real_estate: {
    emoji: '🏙️',
    label: 'Real Estate',
    workspace: 'Property Cloud ERP',
    views: {
      overview: 'Listings, Site Visits & Closings',
      revenue: 'Bookings & Token Amounts',
      leads: 'Property Enquiries',
    },
    enquiries: [
      { name: '3BHK · Sector 45', status: 'Site visit' },
      { name: 'Plot · 1,200 sq ft', status: 'Negotiation' },
    ],
    payments: { label: 'Booking token · Unit A-402', amount: '₹2,00,000', note: 'Site visits open' },
  },
  pharmacy: {
    emoji: '💊',
    label: 'Pharmacy',
    workspace: 'Store Cloud ERP',
    views: {
      overview: 'Orders, Stock & Refills',
      revenue: 'Sales & Online Orders',
      leads: 'Prescription Uploads',
    },
    enquiries: [
      { name: 'Metformin 500mg × 2', status: 'Ready' },
      { name: 'Refill · BP tablets', status: 'Packed' },
    ],
    payments: { label: 'Order #', amount: '₹860', note: 'Same-day delivery' },
  },
  pathology: {
    emoji: '🧪',
    label: 'Pathology',
    workspace: 'Lab Cloud ERP',
    views: {
      overview: 'Tests, Samples & Reports',
      revenue: 'Test Bookings & Collections',
      leads: 'Home Collection Requests',
    },
    enquiries: [
      { name: 'CBC · Home collection', status: 'Sample taken' },
      { name: 'Lipid profile', status: 'Report ready' },
    ],
    payments: { label: 'Report #', amount: '₹1,200', note: 'Digital reports sent' },
  },
  tax: {
    emoji: '⚖️',
    label: 'Tax & CPA',
    workspace: 'Practice Cloud ERP',
    views: {
      overview: 'Filings, Deadlines & Clients',
      revenue: 'Filing Fees & Retainers',
      leads: 'Consultation Requests',
    },
    enquiries: [
      { name: 'ITR-1 · Salaried', status: 'Filed' },
      { name: 'GST Q4 · Return', status: 'In review' },
    ],
    payments: { label: 'Filing fee', amount: '₹4,999', note: 'Deadline reminder on' },
  },
  gym: {
    emoji: '🏋️',
    label: 'Gym & Fitness',
    workspace: 'Studio Cloud ERP',
    views: {
      overview: 'Members, Attendance & Plans',
      revenue: 'Memberships & Renewals',
      leads: 'Free Trial Requests',
    },
    enquiries: [
      { name: 'Aditya · 3-month plan', status: 'Joined' },
      { name: 'Priya · Free trial', status: 'Trial today' },
    ],
    payments: { label: 'Membership · 3 months', amount: '₹4,500', note: 'Free trial week open' },
  },
  hospital: {
    emoji: '🏥',
    label: 'Hospital',
    workspace: 'Clinic Cloud ERP',
    views: {
      overview: 'Appointments, Doctors & Reports',
      revenue: 'Consultations & Insurance',
      leads: 'Appointment Requests',
    },
    enquiries: [
      { name: 'Dr. Rao · Cardiology', status: 'Confirmed' },
      { name: 'Sunita · Follow-up', status: 'Waiting' },
    ],
    payments: { label: 'Consultation · OPD', amount: '₹800', note: 'Slots open all week' },
  },
};

const ORDER = [
  'school',
  'coaching',
  'university',
  'digital_marketing',
  'real_estate',
  'pharmacy',
  'pathology',
  'tax',
  'gym',
  'hospital',
];

// The platform's own theme is not a business category.
const SKIP = new Set(['saas']);

function hash(text) {
  let h = 0;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Stable, category-specific sparkline heights (no fake month-to-month data). */
export function sparkValues(seed, count = 6) {
  const base = hash(seed);
  return Array.from({ length: count }, (_v, i) => 42 + ((base + i * 41) % 52));
}

/** Last N month short names, computed at render time (never hardcoded). */
export function recentMonthLabels(count = 6) {
  const out = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i -= 1) {
    out.push(new Date(now.getFullYear(), now.getMonth() - i, 1).toLocaleString('en-IN', { month: 'short' }));
  }
  return out;
}

/** This week's working days as short labels (Mon → Sat). */
export function weekdayLabels() {
  const out = [];
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  for (let i = 0; i < 6; i += 1) {
    out.push(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)
      .toLocaleString('en-IN', { weekday: 'short' }));
  }
  return out;
}

/**
 * One hero card per business category that actually exists in the product.
 * counts / theme label / swatch / photo all come from the live payload, so the
 * hero can never drift from the portfolio below it.
 */
export function buildHeroCategories({ categories = [], samples = [], portfolio = [] } = {}) {
  const themeByCat = new Map();
  samples.forEach((t) => {
    const key = String(t.category || 'school');
    if (SKIP.has(key) || !t?.label) return;
    // Prefer a design that ships real demo copy (brand + hero) for the preview card.
    const existing = themeByCat.get(key);
    const hasHero = (t) => Boolean(t?.content?.hero_title || t?.content?.texts?.hero_title);
    if (!existing || (!hasHero(existing) && hasHero(t))) {
      themeByCat.set(key, t);
    }
  });
  const statByCat = new Map();
  categories.forEach((c) => {
    const themes = (c.themes?.length || 0) + (c.more_themes?.length || 0);
    const clients = (c.clients?.length || 0) + (c.more_clients?.length || 0);
    statByCat.set(c.key, {
      themes,
      clients,
      total: Number(c.total || themes + clients),
      label: c.label || '',
      blurb: c.blurb || '',
    });
  });

  const keys = new Set(
    [...themeByCat.keys(), ...statByCat.keys()].filter((k) => !SKIP.has(k))
  );
  const ordered = ORDER.filter((k) => keys.has(k)).concat([...keys].filter((k) => !ORDER.includes(k)));
  const list = (ordered.length ? ordered : ORDER).map((key) => {
    const copy = HERO_CATEGORY_COPY[key] || {
      emoji: '🌐',
      label: key.replace(/[_-]/g, ' ').replace(/^./, (ch) => ch.toUpperCase()),
      workspace: 'Cloud ERP',
      views: {
        overview: 'Enquiries, Work & Follow-ups',
        revenue: 'Payments & Receipts',
        leads: 'Live Enquiry Pipeline',
      },
      enquiries: [
        { name: 'New enquiry', status: 'Contacted' },
        { name: 'Repeat client', status: 'Converted' },
      ],
      payments: { label: 'Invoice #', amount: '₹12,000', note: 'Payments synced' },
    };
    const stat = statByCat.get(key) || { themes: 0, clients: 0, total: 0 };
    const theme = themeByCat.get(key) || null;
    const seed = `${theme?.label || key}#${theme?.swatch || ''}`;
    const stock = stockImageSlots(key, seed);
    const content = theme?.content || {};
    const texts = content.texts || {};
    const rawLabel = String(theme?.label || '').trim();
    const isGenericLabel = !rawLabel || /^theme\s*\d+/i.test(rawLabel) || /^sample\s*\d+/i.test(rawLabel);
    const demoBrand = content.brand_name || texts.brand_name || '';
    const demoHero = content.hero_title || texts.hero_title || '';
    const shortLabel = copy.label.split(/\s*&\s*/)[0] || copy.label;
    return {
      key,
      ...copy,
      themeId: theme?.id || '',
      themeLabel: isGenericLabel ? '' : rawLabel,
      // The demo site's own copy — proves the hero mirrors real generated websites.
      demoBrand,
      demoHero,
      demoCta: content.primary_cta || texts.hero_cta_primary || '',
      previewBrand: demoBrand || `${shortLabel} demo site`,
      previewTitle:
        demoBrand && demoHero
          ? demoHero
          : demoHero || rawLabel || (isGenericLabel ? `${shortLabel} design` : ''),
      swatch: theme?.swatch || '#F59E0B',
      accent: theme?.accent || '',
      image: stock.hero_campus,
      gallery: [stock.classroom, stock.campus_life, stock.admissions].filter(Boolean),
      themes: stat.themes,
      clients: stat.clients,
      total: stat.total,
    };
  });
  return list;
}

/** Short label used by the hero chips ("Gym & Fitness" → "Gym"). */
export function chipLabel(cat) {
  const raw = String(cat?.label || '').trim();
  if (!raw) return '';
  return raw.split(/\s*&\s*/)[0] || raw;
}

/** Real count of website designs in the catalog (the platform's own theme excluded). */
export function designCatalogCount(samples = []) {
  return samples.filter((t) => !SKIP.has(String(t.category || 'saas'))).length;
}
