import { bandColor, ensureText } from './colorSafe';

export const PRESET_THEME_HEX = {
  emerald: '#00703c',  // Theme 1 · Classic Campus Green
  crimson: '#9b0c29',  // Theme 2 · Orchids International Crimson
  royal: '#0d2d52',    // Theme 3 · DIS Edge Deep Navy & Amber
  indigo: '#0b3c63',   // Theme 4 · GD Goenka Navy & Crimson
};

export const SCHOOL_THEME_PRESETS = [
  {
    id: 'emerald',
    name: 'Theme 1',
    tag: 'Theme 1 · CBSE',
    desc: 'Clean white & heritage green layout with announcement ticker, full-width campus slider, academics showcase & admissions banner.',
    image: '/samples/school-emerald.png',
    swatch: '#00703c',
    accent: '#facc15',
  },
  {
    id: 'crimson',
    name: 'Theme 2',
    tag: 'Theme 2 · ICSE',
    desc: 'Bold crimson & black international school layout with hero admission form, interactive lab cards, parent reviews & FAQ accordion.',
    image: '/samples/school-crimson.png',
    swatch: '#9b0c29',
    accent: '#facc15',
  },
  {
    id: 'royal',
    name: 'Theme 3',
    tag: 'Theme 3 · CBSE',
    desc: 'Deep navy portal bar, warm amber Campus Life showcase, serif institutional header & clean white footer.',
    image: '/samples/school-royal.png',
    swatch: '#0d2d52',
    accent: '#ea9c46',
  },
  {
    id: 'indigo',
    name: 'Theme 4',
    tag: 'Theme 4 · IB',
    desc: 'Prussian navy & crimson campus portal with hero enquiry form, Principal & Vision/Mission grid, circulars, achievers & FAQ.',
    image: '/samples/school-indigo.png',
    swatch: '#0b3c63',
    accent: '#b91c1c',
  },
];

export function resolveThemeHex(val) {  if (/^#[0-9a-fA-F]{6}$/.test(val || '')) return val.toLowerCase();
  return PRESET_THEME_HEX[(val || '').toLowerCase()] || PRESET_THEME_HEX.emerald;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixRgb(rgb, target, amount) {
  return rgb.map((c, i) => Math.round(c + (target[i] - c) * amount));
}

function rgbStr(rgb) {
  return `${rgb[0]} ${rgb[1]} ${rgb[2]}`;
}

export function buildThemePalette(themeColor) {
  const hex = resolveThemeHex(themeColor);
  const base = hexToRgb(hex);
  const white = [255, 255, 255];
  const black = [9, 13, 24];
  const toHex = (arr) => `#${arr.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  // Brand shades double as text on white pages *and* as fills under white text.
  // A pale brand (custom hex, pastel AI theme) would be unreadable both ways, so
  // the two "ink" steps are darkened just enough. Dark brands stay untouched.
  return {
    hex,
    s50: toHex(mixRgb(base, white, 0.93)),
    s100: toHex(mixRgb(base, white, 0.84)),
    s200: toHex(mixRgb(base, white, 0.68)),
    s500: ensureText(toHex(mixRgb(base, white, 0.12)), '#ffffff', 4.5),
    s600: bandColor(hex),
    s700: bandColor(toHex(mixRgb(base, black, 0.16))),
    s800: toHex(mixRgb(base, black, 0.34)),
    s900: toHex(mixRgb(base, black, 0.56)),
    s950: toHex(mixRgb(base, black, 0.76)),
  };
}

export function applyDashboardTheme(themeColor, schoolId = null) {
  const hex = resolveThemeHex(themeColor);
  const base = hexToRgb(hex);
  const white = [255, 255, 255];
  const black = [9, 13, 24];

  const ramp = {
    50: mixRgb(base, white, 0.93),
    100: mixRgb(base, white, 0.84),
    200: mixRgb(base, white, 0.68),
    300: mixRgb(base, white, 0.46),
    400: mixRgb(base, white, 0.24),
    500: mixRgb(base, white, 0.1),
    600: base,
    700: mixRgb(base, black, 0.16),
    800: mixRgb(base, black, 0.32),
    900: mixRgb(base, black, 0.5),
    950: mixRgb(base, black, 0.7),
  };

  const root = document.documentElement;
  Object.entries(ramp).forEach(([shade, rgb]) => {
    root.style.setProperty(`--brand-${shade}`, rgbStr(rgb));
  });

  if (schoolId) {
    try {
      localStorage.setItem(`eduvault_theme_${schoolId}`, themeColor || 'emerald');
    } catch {}
  }
}

export function getCachedSchoolTheme(schoolId) {
  if (!schoolId) return 'emerald';
  try {
    return localStorage.getItem(`eduvault_theme_${schoolId}`) || 'emerald';
  } catch {
    return 'emerald';
  }
}

export function resetDashboardTheme() {
  applyDashboardTheme('emerald');
}

// ---- Platform (Super Admin) brand theme — single source of truth for every dashboard ----

const PLATFORM_THEME_KEY = 'eduvault_platform_theme';
export const DEFAULT_PLATFORM_THEME = '#ee6330';

export function getCachedPlatformTheme() {
  try {
    return localStorage.getItem(PLATFORM_THEME_KEY) || DEFAULT_PLATFORM_THEME;
  } catch {
    return DEFAULT_PLATFORM_THEME;
  }
}

export function setCachedPlatformTheme(hex) {
  try {
    localStorage.setItem(PLATFORM_THEME_KEY, resolveThemeHex(hex || DEFAULT_PLATFORM_THEME));
  } catch {}
}

/** Apply the platform brand colour — used identically by Super Admin and every school dashboard. */
export function applyPlatformTheme(hex) {
  const theme = resolveThemeHex(hex || DEFAULT_PLATFORM_THEME);
  setCachedPlatformTheme(theme);
  applyDashboardTheme(theme);
  return theme;
}

export async function syncPlatformTheme() {
  try {
    const res = await fetch('/api/v1/public/app-theme');
    if (!res.ok) throw new Error('theme fetch failed');
    const data = await res.json();
    return applyPlatformTheme(data?.theme_color);
  } catch {
    return applyPlatformTheme(getCachedPlatformTheme());
  }
}
