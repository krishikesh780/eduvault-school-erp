// Curated free stock photography (Pexels) for AI-generated themes.
// DeepSeek is text-only, so images are mapped locally by category — zero API key,
// zero cost, instant load. Super Admin can still override any slot by uploading.
const PEXELS = (id, w = 1400) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}`;

// Order matches THEME_IMAGE_SLOTS: hero, classroom, admissions, campus_life, stats_banner, enquiry
const SETS = {
  school: [
    [256541, 1181396, 8613089, 4145190, 267885, 5905445],
    [207691, 1720186, 5212345, 5088017, 301926, 256490],
  ],
  coaching: [
    [4145190, 5212345, 5905445, 8613089, 1720186, 4145153],
    [5905709, 6186138, 256541, 207691, 267885, 1181396],
  ],
};

const SLOT_KEYS = ['hero_campus', 'classroom', 'admissions', 'campus_life', 'stats_banner', 'enquiry_banner'];

function hashSeed(text) {
  let h = 0;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Six stock photos for a category, deterministic per theme key. */
export function stockImageSet(category, seed = '') {
  const pool = SETS[(category || '').toLowerCase()] || SETS.school;
  const ids = pool[hashSeed(seed) % pool.length];
  return ids.map((id) => PEXELS(id));
}

/** Slot-keyed stock images, ready to merge with uploaded overrides. */
export function stockImageSlots(category, seed = '') {
  const urls = stockImageSet(category, seed);
  const out = {};
  SLOT_KEYS.forEach((key, i) => {
    out[key] = urls[i];
  });
  return out;
}

export { SLOT_KEYS };
