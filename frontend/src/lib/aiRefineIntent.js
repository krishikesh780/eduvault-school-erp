// What a refine message in the studio actually asks for.
//
// A v0-style loop must not rebuild the whole site for "make the hero bolder" —
// that burns an AI build and throws away copy the client already approved.
// This is a deterministic (no LLM, no quota) parser over the studio's own
// vocabulary: it decides between one section, the design, or a full rebuild.
//
// The section keys are exactly the ones `POST /website/ai/builder/rewrite-section`
// accepts, so an intent can never produce a 400.
export const REWRITABLE_SECTIONS = [
  'tagline',
  'hero_title',
  'hero_subtitle',
  'about_title',
  'about_description',
  'principal_message',
  'admission_notice',
  'footer_note',
];

export const SECTION_LABELS = {
  tagline: 'Tagline',
  hero_title: 'Hero heading',
  hero_subtitle: 'Hero description',
  about_title: 'About heading',
  about_description: 'About text',
  principal_message: "Leader's message",
  admission_notice: 'Admission notice',
  footer_note: 'Footer line',
};

// Order matters: the first match wins, so a specific noun ("hero heading")
// is checked before the generic "about"/"text" fallbacks.
const SECTION_RULES = [
  ['footer_note', /\b(footer|foot note|bottom line)\b/],
  ['admission_notice', /\b(admission|admissions|enrol|enroll|intake|notice|announcement)\b/],
  ['principal_message', /\b(principal|director|founder|owner|leader|leadership|head (?:doctor|coach)|managing partner)\b/],
  ['about_title', /\babout (?:us )?(?:heading|title|headline)\b/],
  ['about_description', /\b(about(?: us)?(?: (?:text|section|copy|paragraph))?|introduction|who we are)\b/],
  ['hero_subtitle', /\b(sub(?: |-)?title|subhead(?:ing)?|hero (?:text|description|copy|line|paragraph))\b/],
  ['hero_title', /\b(hero|headline|main heading|main title|headline|banner title|title)\b/],
  ['tagline', /\b(tag ?line|slogan|strapline|motto)\b/],
];

const THEME_RULES = /\b(theme|design|template|layout|palette|colou?rs?|look and feel|style it|styling)\b/;
const REBUILD_RULES =
  /\b(rebuild|start over|from scratch|fresh (?:site|website)|whole (?:site|website)|regenerate (?:everything|all)|new website|again with ai)\b/i;

// Words that describe HOW the copy should read — passed to the rewrite as tone.
const TONE_RULES = [
  ['premium, formal', /\b(premium|luxur|elegant|upmarket|posh|upscale)\b/],
  ['professional, confident', /\b(professional|corporate|authoritative)\b/],
  ['friendly, warm', /\b(friendly|warm|welcoming|approachable)\b/],
  ['bold, punchy', /\b(bold|punchy|strong|impactful|aggressive)\b/],
  ['short, concise', /\b(shorter|short|concise|trim|brief|tight)\b/],
  ['playful, energetic', /\b(playful|fun|energetic|young|sporty)\b/],
];

// "use the emerald design" / "make it blue" — a named design beats the generic
// theme intent, because a free design swap needs no AI at all.
const THEME_NAMES = [
  ['emerald', /\b(emerald|green|forest)\b/],
  ['crimson', /\b(crimson|maroon|burgundy|red)\b/],
  ['royal', /\b(royal|navy|blue)\b/],
  ['indigo', /\b(indigo|purple|violet|tech)\b/],
];

function pickTone(text) {
  for (const [tone, re] of TONE_RULES) {
    if (re.test(text)) return tone;
  }
  return '';
}

/**
 * @param {string} text raw message from the composer
 * @param {string[]} themeKeys design keys that exist in this client's catalogue
 * @returns {{kind: 'section'|'theme'|'rebuild'|'unknown', section?: string, theme?: string, tone?: string}}
 */
export function parseRefine(text, themeKeys = []) {
  const raw = String(text || '').trim();
  if (!raw) return { kind: 'unknown' };
  const lower = raw.toLowerCase();
  const tone = pickTone(lower);
  const wanted = new Set((themeKeys || []).map((k) => String(k).toLowerCase()));

  // A full rebuild is destructive and costs an AI build, so it must be explicit.
  if (REBUILD_RULES.test(lower)) return { kind: 'rebuild', tone };

  const named = THEME_NAMES.find(([, re]) => re.test(lower));
  if (named) {
    const key = named[0];
    // Only promise a design swap when that design is actually available; a
    // locked design must go through the plan upsell instead of silently failing.
    if (!wanted.size || wanted.has(key)) return { kind: 'theme', theme: key, tone };
  }

  for (const [section, re] of SECTION_RULES) {
    if (re.test(lower)) return { kind: 'section', section, tone };
  }

  if (THEME_RULES.test(lower)) return { kind: 'theme', tone };
  return { kind: 'unknown', tone };
}

/** Human summary used by the chat transcript ("Hero heading rewritten"). */
export function describeRefine(intent) {
  if (!intent) return '';
  if (intent.kind === 'section') return SECTION_LABELS[intent.section] || 'Section';
  if (intent.kind === 'theme') return intent.theme ? `${intent.theme} design` : 'Design';
  if (intent.kind === 'rebuild') return 'Full rebuild';
  return '';
}
