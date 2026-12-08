// Action chips under the AI Studio composer.
//
// A chip must do something the moment it is clicked. Brief-style suggestions
// ("State Board school in Partawal with strong results") only make sense
// *before* a build; once a draft exists they hit the refine parser, match no
// rule, and the studio answers "I can rewrite one section..." — a dead button.
//
// So every chip here carries its intent as DATA (`action`), never as a phrase
// the regex has to guess. Sections are limited to the keys
// `POST /website/ai/builder/rewrite-section` accepts, so a chip can never 400.
import { REWRITABLE_SECTIONS } from './aiRefineIntent';

const SECTIONS = new Set(REWRITABLE_SECTIONS);

const SECTION_CHIPS = [
  {
    key: 'hero',
    label: 'Shorten the hero',
    text: 'Make the hero shorter',
    section: 'hero_title',
    tone: 'short, concise',
  },
  {
    key: 'about',
    label: 'Warmer about text',
    text: 'Make the about text warmer',
    section: 'about_description',
    tone: 'friendly, warm',
  },
  {
    key: 'tagline',
    label: 'Punchier tagline',
    text: 'Make the tagline punchier',
    section: 'tagline',
    tone: 'bold, punchy',
  },
  {
    key: 'leader',
    // `copy.leader` is the noun ("Principal", "Head Coach", "Owner"), which
    // reads better than the field label ("Principal's message / speech").
    label: (copy) => {
      const who = String(copy?.leader || 'Owner').toLowerCase();
      return `Friendlier ${who}'s message`;
    },
    text: 'Make the leader message friendlier',
    section: 'principal_message',
    tone: 'friendly, warm',
  },
];

/**
 * Post-build chips: one section rewrite each, plus a free design swap when the
 * plan exposes more than one design.
 *
 * @param {string} category resolved vertical key (unused wording-wise, kept so
 *   callers can pass it without branching)
 * @param {{themeKeys?: string[], copy?: object, allowRewrite?: boolean}} [opts]
 * @returns {Array<{key:string,label:string,text:string,action:object}>}
 */
export function refineActions(category, { themeKeys = [], copy = {}, allowRewrite = true } = {}) {
  const out = [];
  SECTION_CHIPS.forEach((c) => {
    // No rewrite entitlement → drop the chip instead of offering a button whose
    // only outcome is "not on your plan". The canvas editor is the free path.
    if (!allowRewrite || !SECTIONS.has(c.section)) return;
    out.push({
      key: c.key,
      label: typeof c.label === 'function' ? c.label(copy) : c.label,
      text: c.text,
      action: { kind: 'section', section: c.section, tone: c.tone, category },
    });
  });
  if ((themeKeys || []).length > 1) {
    out.push({
      key: 'design',
      label: 'Try another design',
      text: 'Try another design',
      action: { kind: 'theme', category },
    });
  }
  return out;
}
