import { stockImageSlots } from './themeStockImages';

// Hero showcase = live, category-driven preview of a real generated website.
// Only the *label* is static (every business names itself differently); every
// theme name, colour and image comes from the live API.
export const HERO_CATEGORY_COPY = {
  school: { emoji: '🏫', label: 'School' },
  coaching: { emoji: '🎯', label: 'Coaching' },
  university: { emoji: '🎓', label: 'University' },
  digital_marketing: { emoji: '📈', label: 'Agency' },
  real_estate: { emoji: '🏙️', label: 'Real Estate' },
  pharmacy: { emoji: '💊', label: 'Pharmacy' },
  pathology: { emoji: '🧪', label: 'Pathology' },
  tax: { emoji: '⚖️', label: 'Tax & CPA' },
  it_consultancy: { emoji: '💻', label: 'IT & Consulting' },
  gym: { emoji: '🏋️', label: 'Gym & Fitness' },
  hospital: { emoji: '🏥', label: 'Hospital' },
  factory: { emoji: '🏭', label: 'Factory' },
  local_service: { emoji: '💇', label: 'Salon & Service' },
  pg: { emoji: '🏠', label: 'PG & Hostel' },
  food: { emoji: '🍱', label: 'Food & Tiffin' },
  professional: { emoji: '🧰', label: 'Professional' },
  local: { emoji: '🏪', label: 'Local & Professional' },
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
  'it_consultancy',
  'gym',
  'hospital',
  'factory',
  'local_service',
  'pg',
  'food',
  'professional',
  'local',
];

// The platform's own theme is not a business category.
const SKIP = new Set(['saas']);

/**
 * One hero card per business category that actually exists in the product.
 * theme name / swatch / photo all come from the live payload, so the hero can
 * never drift from the portfolio below it.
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
  return (ordered.length ? ordered : ORDER).map((key) => {
    const copy = HERO_CATEGORY_COPY[key] || {
      emoji: '🌐',
      label: key.replace(/[_-]/g, ' ').replace(/^./, (ch) => ch.toUpperCase()),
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
}

/** Short label used by the hero chips ("Gym & Fitness" → "Gym"). */
export function chipLabel(cat) {
  const raw = String(cat?.label || '').trim();
  if (!raw) return '';
  return raw.split(/\s*&\s*/)[0] || raw;
}
