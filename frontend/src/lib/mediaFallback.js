// Graceful <img> fallbacks: a missing upload must never leave a broken image.
import { THEME_IMAGE_SLOTS } from './themeImages';

const DEFAULTS = Object.fromEntries(THEME_IMAGE_SLOTS.map((s) => [s.key, s.defaultUrl]));
const BRAND_FALLBACK = DEFAULTS.hero_campus || '/images/hero-campus.jpg';

/** Bundled default for a theme image slot (hero_campus, classroom, …). */
export function themeFallback(key) {
  return DEFAULTS[key] || BRAND_FALLBACK;
}

/**
 * `onError` handler for theme <img> tags.
 * Usage: <img src={imgs.hero_campus} onError={onMediaError('hero_campus')} />
 */
export function onMediaError(key) {
  return (event) => {
    const el = event?.currentTarget;
    if (!el) return;
    const fallback = themeFallback(key);
    if (el.dataset.fallback === '1' || el.src.endsWith(fallback)) {
      el.style.visibility = 'hidden';
      return;
    }
    el.dataset.fallback = '1';
    el.src = fallback;
  };
}
