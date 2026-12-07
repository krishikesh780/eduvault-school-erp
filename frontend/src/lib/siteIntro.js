// Dynamic AI opening lines for "Build with AI".
// 10 variants per category pick, seeded by the client so every tenant sees a
// different greeting and the same client always sees the same one.
import { CATEGORY_LABEL } from './siteCategories';
import { siteCopy } from './siteCategoryCopy';

const lines = [
  (c, n) => `Hi! I'm your AI website builder. Give me a minute and ${n} gets a full ${c.label} website — theme, photos and copy.`,
  (c, n) => `Hey 👋 I'm the AI behind ${n}'s new site. I already read your ${c.entity} profile, so short answers are enough.`,
  (c, n) => `Hello! AI builder here. I'll write the hero, about, ${c.services} and contact pages for ${n} — you only review.`,
  (c, n) => `I'm your AI designer for ${n}. Tell me one thing that makes you different and I'll handle the rest.`,
  (c, n) => `Ready in about two minutes. I pick the theme from your logo, then write every page for ${n}.`,
  (c, n) => `Hi! ${n}'s registration details are already loaded below — nothing to type twice.`,
  (c, n) => `Hey, I'm the AI for ${c.label} websites. ${n} is already set up on my side — let's finish the pretty part.`,
  (c, n) => `Welcome! I'll turn ${n} into a live ${c.entity.toLowerCase()} website without a designer or code.`,
  (c, n) => `Hi — AI builder ready. One idea from you, and I'll write copy, pick photos and set the brand colour.`,
  (c, n) => `I'm the AI that builds ${n}'s site. Few questions, then publish — you can edit every line after.`,
];

const SCHOOL_LINES = [
  (c, n) => `Hi! I'm your AI website builder. Tell me about ${n} and I'll write a full school site — admissions page included.`,
  (c, n) => `Hey 👋 I'm the AI building ${n}'s website. I already have your board, city and principal details.`,
  (c, n) => `Hello! AI builder here. I'll write your hero, about, admissions notice and fee enquiry pages for ${n}.`,
  (c, n) => `I'm your AI designer for ${n}. One line about what makes the school special and I'll do the rest.`,
  (c, n) => `Ready in about two minutes. I pick the theme from your logo, then write every page for ${n}.`,
  (c, n) => `Hi! ${n}'s registration details are already in front of me — nothing to type twice.`,
  (c, n) => `Hey, I'm the AI for school websites. ${n} is already set up on my side — let's finish the pretty part.`,
  (c, n) => `Welcome! I'll turn ${n} into a live admissions-ready website without a designer or code.`,
  (c, n) => `Hi — AI builder ready. One line from you, and I'll write copy, pick photos and set the brand colour.`,
  (c, n) => `I'm the AI that builds ${n}'s site. Few questions, then publish — you can edit every line after.`,
];

function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) % 1000003;
  return h;
}

/** Deterministic opening line for one client + category (10 variants). */
export function aiIntro({ category = 'school', name = '', seed = '' } = {}) {
  const id = String(category || 'school').toLowerCase();
  const copy = siteCopy(id);
  const pool = String(id) === 'school' ? SCHOOL_LINES : lines;
  const entityName = String(name || '').trim() || `your ${copy.entity.toLowerCase()}`;
  const key = `${id}|${entityName}|${seed}`;
  const pick = pool[hash(key) % pool.length];
  const label = CATEGORY_LABEL[id] || copy.entity;
  return pick({ label, entity: copy.entity, services: copy.services }, entityName);
}
