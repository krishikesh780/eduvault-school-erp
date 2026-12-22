import React from 'react';
import useSiteInlineEdit from './useSiteInlineEdit';
import { bandColor, ensureText, isLight, readableOn } from '../../lib/colorSafe';

/**
 * Per-section look: one curated background tone, one font token, and two free
 * colour overrides — `bg` (section background) and `ink` (section text).
 * Stored in `theme_controls.section_style[key] = { tone, font, bg, ink }`, so a
 * client can restyle a single section without breaking the template.
 *
 * Lives here (not inside one theme) because every AI/category theme renders its
 * sections through `GenericThemeView`, and the shared bars (announcement, top
 * utility) use the same engine keyed by their own id.
 */
export const SKIN_FONT_STACKS = {
  serif: "Georgia, 'Times New Roman', serif",
  mono: "'Courier Prime', 'Courier New', monospace",
};

export const SKIN_HEX_RE = /^#[0-9a-f]{6}$/i;

/** A stored colour override, or '' when it is not a valid hex. */
export function skinHex(value) {
  const raw = String(value || '').trim().toLowerCase();
  return SKIN_HEX_RE.test(raw) ? raw : '';
}

export const SECTION_SKIN_CSS = `
  [data-skin][data-skin-tone] > :is(section, div),
  [data-skin][data-skin-bg] > :is(section, div){background-color:transparent !important;background-image:none !important}
  [data-skin-tone="tint"]{background-color:var(--skin-tint)}
  [data-skin-tone="dark"]{background-color:#0b1220}
  [data-skin-tone="bold"]{background-color:var(--skin-brand)}
  [data-skin][data-skin-bg]{background-color:var(--skin-bg) !important}
  [data-skin-tone="dark"] :is(h1,h2,h3,h4,strong,p,li,li span,small,figcaption){color:#ffffff !important}
  [data-skin-tone="bold"] :is(h1,h2,h3,h4,strong,p,li,li span,small,figcaption){color:#ffffff !important}
  [data-skin-tone="dark"] :is(a:not([class*="bg-"]),a span){color:#ffffff !important}
  [data-skin-tone="bold"] :is(a:not([class*="bg-"]),a span){color:#ffffff !important}
  [data-skin-tone="dark"] :is([class*="bg-white"],[class*="bg-slate-50"]):is(h1,h2,h3,h4,p,li,span,small){color:#0f172a !important}
  [data-skin-tone="bold"] :is([class*="bg-white"],[class*="bg-slate-50"]):is(h1,h2,h3,h4,p,li,span,small){color:#0f172a !important}
  [data-skin][data-skin-ink] :is(h1,h2,h3,h4,strong,p,li,label,small,figcaption,blockquote){color:var(--skin-ink) !important}
  [data-skin][data-skin-ink] :is(li span,td,th,dt,dd){color:var(--skin-ink) !important}
  [data-skin][data-skin-ink] :is(a:not([class*="bg-"]),a span){color:var(--skin-ink) !important}
  [data-skin][data-skin-ink] :is([class*="bg-white"],[class*="bg-slate-50"]):is(h1,h2,h3,h4,p,li,span,small){color:#0f172a !important}
  /* Lead forms / success cards sit on dark bands — keep readable ink on white panels */
  .lead-form-surface{color:#0f172a !important}
  [data-skin-tone="dark"] .lead-form-surface :is(h1,h2,h3,h4,p,span,small,label,div,li),
  [data-skin-tone="bold"] .lead-form-surface :is(h1,h2,h3,h4,p,span,small,label,div,li),
  [data-skin][data-skin-ink] .lead-form-surface :is(h1,h2,h3,h4,p,span,small,label,div,li){color:inherit !important}
  .lead-form-surface .text-slate-600{color:#475569 !important}
  .lead-form-surface .text-slate-500{color:#64748b !important}
  .lead-form-surface .text-slate-900{color:#0f172a !important}
  .lead-form-error{color:#7f1d1d !important}
  .lead-form-error p{color:#7f1d1d !important}
  [data-skin-font] :is(h1,h2,h3,h4,p,li,li span){font-family:var(--skin-font) !important}
`;

/** True when this skin actually changes anything (cheap early exit). */
export function skinIsSet(skin) {
  if (!skin || typeof skin !== 'object') return false;
  const tone = String(skin.tone || 'inherit').toLowerCase();
  return tone !== 'inherit' || Boolean(skin.font && skin.font !== 'inherit') || Boolean(skinHex(skin.bg)) || Boolean(skinHex(skin.ink));
}

/**
 * Resolve a skin to concrete colours so text never lands on a same-coloured
 * band: a filled section gets ink that reads on it, and a light fill will not
 * keep the "dark" white-text tone.
 */
export function resolveSkin(skin, primary) {
  const tone = String(skin?.tone || 'inherit').toLowerCase();
  const bg = skinHex(skin?.bg);
  const ink = skinHex(skin?.ink);
  // The paper this section actually paints behind its text.
  const paper = bg || (tone === 'dark' ? '#0b1220' : tone === 'bold' ? bandColor(primary || '#0f172a') : tone === 'tint' ? '#ffffff' : '');
  let toneSide = tone;
  let outInk = ink;
  if (bg) {
    // A pale section fill can never carry the forced white of dark/bold tones.
    if ((tone === 'dark' || tone === 'bold') && isLight(bg)) toneSide = 'inherit';
    if (!outInk) outInk = readableOn(bg);
  }
  if (outInk && paper) {
    // Respect the client's colour, but never below the readable minimum.
    const fixed = ensureText(outInk, paper, 3);
    outInk = fixed;
  }
  return { tone: toneSide, bg, ink: outInk, paper };
}

export default function SectionSkin({ id, skin, primary, children }) {
  // Edit mode keeps the wrapper even with no styling yet, so the on-page paint
  // bucket can find this band and fill it. Visitors get no extra markup.
  const { editMode } = useSiteInlineEdit();
  const tone = String(skin?.tone || 'inherit').toLowerCase();
  const stack = SKIN_FONT_STACKS[String(skin?.font || '').toLowerCase()] || '';
  const { tone: safeTone, bg, ink } = resolveSkin(skin, primary);
  // Nothing chosen: render the theme untouched (no extra wrapper in the DOM).
  if (tone === 'inherit' && !stack && !bg && !ink && !editMode) return children;
  const style = {};
  if (safeTone === 'tint') style['--skin-tint'] = `${primary}0d`;
  if (safeTone === 'bold') style['--skin-brand'] = bandColor(primary || '#0f172a');
  if (stack) style['--skin-font'] = stack;
  if (bg) style['--skin-bg'] = bg;
  if (ink) style['--skin-ink'] = ink;
  return (
    <div
      data-skin={id}
      data-skin-tone={safeTone === 'inherit' ? undefined : safeTone}
      data-skin-font={stack ? String(skin.font).toLowerCase() : undefined}
      data-skin-bg={bg || undefined}
      data-skin-ink={ink || undefined}
      style={style}
    >
      {children}
    </div>
  );
}
