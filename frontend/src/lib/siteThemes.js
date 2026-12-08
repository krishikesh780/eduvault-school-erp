// Fallback catalog for the shipped website designs. The live list always comes
// from the backend registry (`/public/website-samples`), so Super Admin can add
// or retire themes without a frontend change.
export const SITE_LAYOUT_IDS = ['emerald', 'crimson', 'royal', 'indigo'];

export const SITE_SAMPLE_THEMES = [
  {
    id: 'emerald',
    label: 'Emerald Classic',
    tag: 'CBSE · heritage green',
    layout: 'emerald',
    hex: '#00703c',
    accent: '#facc15',
    image: '/samples/school-emerald.png',
    desc: 'Clean white & heritage green layout with announcement ticker, campus slider, academics showcase and admissions banner.',
  },
  {
    id: 'crimson',
    label: 'Crimson Classic',
    tag: 'ICSE · bold crimson',
    layout: 'crimson',
    hex: '#9b0c29',
    accent: '#facc15',
    image: '/samples/school-crimson.png',
    desc: 'Bold crimson international layout with hero admission form, lab cards, parent reviews and FAQ accordion.',
  },
  {
    id: 'royal',
    label: 'Royal Classic',
    tag: 'CBSE · institutional navy',
    layout: 'royal',
    hex: '#0d2d52',
    accent: '#ea9c46',
    image: '/samples/school-royal.png',
    desc: 'Deep navy portal bar, warm amber campus showcase, institutional serif header and clean footer.',
  },
  {
    id: 'indigo',
    label: 'Indigo Classic',
    tag: 'IB · campus portal',
    layout: 'indigo',
    hex: '#0b3c63',
    accent: '#b91c1c',
    image: '/samples/school-indigo.png',
    desc: 'Prussian navy & crimson campus portal with enquiry form, vision grid, circulars and achievers.',
  },
];

export const SITE_THEME_IDS = SITE_SAMPLE_THEMES.map((t) => t.id);

function normalizeLayout(value, fallback = 'emerald') {
  const key = String(value || '').trim().toLowerCase();
  return SITE_LAYOUT_IDS.includes(key) ? key : fallback;
}

export function normalizeSiteTheme(value, allowedIds = SITE_THEME_IDS) {
  const id = String(value || '').trim().toLowerCase();
  const list = Array.isArray(allowedIds) && allowedIds.length ? allowedIds : SITE_THEME_IDS;
  if (list.includes(id)) return id;
  return list[0] || 'emerald';
}

export function siteThemeById(id, samples = SITE_SAMPLE_THEMES) {
  const list = Array.isArray(samples) && samples.length ? samples : SITE_SAMPLE_THEMES;
  const key = String(id || '').trim().toLowerCase();
  return (
    list.find((t) => t.id === key) ||
    SITE_SAMPLE_THEMES.find((t) => t.id === key) ||
    list[0] ||
    SITE_SAMPLE_THEMES[0]
  );
}

// Client's own business category first (stable), then every other category.
// Never filters: a brand-new vertical must still see the full catalogue.
export function orderThemesForCategory(samples, category) {
  const list = Array.isArray(samples) ? samples.filter((s) => s && s.id) : [];
  if (!list.length) return SITE_SAMPLE_THEMES;
  const cat = String(category || 'school').trim().toLowerCase();
  const own = [];
  const rest = [];
  list.forEach((s) => {
    const row = { ...s, ownCategory: String(s.category || 'school').trim().toLowerCase() === cat };
    (row.ownCategory ? own : rest).push(row);
  });
  return [...own, ...rest];
}

// First theme shipped for the client's business category (backend parity).
export function defaultThemeForCategory(samples, category) {
  const ordered = orderThemesForCategory(samples, category);
  const own = ordered.find((t) => t.ownCategory);
  return (own || ordered[0] || SITE_SAMPLE_THEMES[0]).id;
}

export function mergeLiveSamples(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return SITE_SAMPLE_THEMES;
  return samples
    .filter((s) => s && s.id)
    .map((s, i) => {
      const base = siteThemeById(s.id);
      return {
        ...base,
        ...s,
        id: s.id,
        label: s.label || s.name || base.label || `Theme ${i + 1}`,
        tag: s.tag || base.tag,
        layout: normalizeLayout(s.layout || s.id, base.layout || 'emerald'),
        hex: s.swatch || s.hex || base.hex,
        accent: s.accent || base.accent,
        image: s.image || base.image,
        desc: s.desc || base.desc,
      };
    });
}
