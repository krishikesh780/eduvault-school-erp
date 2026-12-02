// Single source of truth for the 4 portfolio website designs
// (matches backend WEBSITE_SAMPLE_THEMES + /public/website-samples).
export const SITE_SAMPLE_THEMES = [
  {
    id: 'emerald',
    label: 'Theme 1',
    tag: 'Theme 1 · CBSE',
    hex: '#00703c',
    accent: '#facc15',
    image: '/samples/school-emerald.png',
    desc: 'Clean white & heritage green layout with announcement ticker, campus slider, academics showcase and admissions banner.',
  },
  {
    id: 'crimson',
    label: 'Theme 2',
    tag: 'Theme 2 · ICSE',
    hex: '#9b0c29',
    accent: '#facc15',
    image: '/samples/school-crimson.png',
    desc: 'Bold crimson international layout with hero admission form, lab cards, parent reviews and FAQ accordion.',
  },
  {
    id: 'royal',
    label: 'Theme 3',
    tag: 'Theme 3 · CBSE',
    hex: '#0d2d52',
    accent: '#ea9c46',
    image: '/samples/school-royal.png',
    desc: 'Deep navy portal bar, warm amber campus showcase, institutional serif header and clean footer.',
  },
  {
    id: 'indigo',
    label: 'Theme 4',
    tag: 'Theme 4 · IB',
    hex: '#0b3c63',
    accent: '#b91c1c',
    image: '/samples/school-indigo.png',
    desc: 'Prussian navy & crimson campus portal with enquiry form, vision grid, circulars and achievers.',
  },
];

export const SITE_THEME_IDS = SITE_SAMPLE_THEMES.map((t) => t.id);

export function normalizeSiteTheme(value) {
  const id = String(value || '').trim().toLowerCase();
  return SITE_THEME_IDS.includes(id) ? id : 'emerald';
}

export function siteThemeById(id) {
  const key = normalizeSiteTheme(id);
  return SITE_SAMPLE_THEMES.find((t) => t.id === key) || SITE_SAMPLE_THEMES[0];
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
        hex: s.swatch || s.hex || base.hex,
        image: s.image || base.image,
        desc: s.desc || base.desc,
      };
    });
}
