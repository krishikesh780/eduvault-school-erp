// Render-time contrast engine.
//
// Every theme (AI + classic) ships colours as plain hex. A client can pick a pale
// brand, or paint a section white, and end up with white text on white paper —
// invisible. These helpers answer, at render time, one question: given this
// background, what colour can a human actually read on it?
//
// Nothing here is saved, so fixing a template instantly fixes every existing site.

const DARK_INK = '#0f172a';
const LIGHT_INK = '#ffffff';

export function safeHex(value, fallback = '') {
  const raw = String(value || '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(raw) ? raw : fallback;
}

export function hexToRgb(hex) {
  const clean = safeHex(hex, '#000000').replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function rgbToHex(rgb) {
  return `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
}

/** Blend `a` towards `b`; amount 0 = a, 1 = b. */
export function mixHex(a, b, amount) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const t = Math.max(0, Math.min(1, Number(amount) || 0));
  return rgbToHex(x.map((v, i) => v + (y[i] - v) * t));
}

export function withAlpha(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, Number(alpha) || 0));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** WCAG relative luminance (0 = black, 1 = white). */
export function relLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
  const l1 = relLuminance(a);
  const l2 = relLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export function isLight(hex) {
  return relLuminance(hex) > 0.5;
}

/** Whichever of dark / light ink reads better on `bg`. */
export function readableOn(bg, dark = DARK_INK, light = LIGHT_INK) {
  const base = safeHex(bg, '#ffffff');
  return contrastRatio(base, dark) >= contrastRatio(base, light) ? dark : light;
}

/**
 * Keep the user's colour, but push it far enough away from the background to be
 * readable (default 4.5:1). Hue survives: we only mix towards white or black.
 */
export function ensureText(fg, bg, min = 4.5) {
  const base = safeHex(bg, '#ffffff');
  const start = safeHex(fg) || readableOn(base);
  if (contrastRatio(start, base) >= min) return start;
  const target = isLight(base) ? '#000000' : '#ffffff';
  // 12 steps is plenty for 4.5:1; return the first readable point.
  for (let i = 1; i <= 12; i += 1) {
    const next = mixHex(start, target, i / 12);
    if (contrastRatio(next, base) >= min) return next;
  }
  return target === '#000000' ? DARK_INK : LIGHT_INK;
}

/**
 * A branded band (contact strip, cards, footer) that white text can sit on.
 * Pale brands get darkened just enough — the tier below primary usually is.
 */
export function bandColor(hex, min = 4.5) {
  const base = safeHex(hex, '#0f172a');
  if (contrastRatio(base, LIGHT_INK) >= min) return base;
  for (let i = 1; i <= 14; i += 1) {
    const next = mixHex(base, '#000000', i / 14);
    if (contrastRatio(next, LIGHT_INK) >= min) return next;
  }
  return '#0b1220';
}

/** Band + the ink that reads on it, for two colour props at once. */
export function bandStyles(hex, min = 4.5) {
  const bg = bandColor(hex, min);
  return {
    bg,
    ink: readableOn(bg),
    soft: withAlpha(readableOn(bg), 0.72),
    softer: withAlpha(readableOn(bg), 0.85),
  };
}
