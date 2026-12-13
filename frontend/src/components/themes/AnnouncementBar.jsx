import React from 'react';
import useSiteInlineEdit from './useSiteInlineEdit';
import SectionSkin, { skinHex } from './SectionSkin';
import { getThemeControls, sectionOn } from '../../lib/themeControls';

/**
 * The announcement strip that sits directly under the top utility bar on every
 * public theme ("Filing season is open — book your slot", "Admissions open…").
 *
 * It used to be raw theme markup: no editor key, no visibility toggle, no colour
 * — so a client could neither restyle nor remove it. Now:
 *
 *   theme_controls.sections.notice_bar       → show / hide
 *   theme_controls.texts.notice_bar_text     → click-to-edit copy
 *   theme_controls.section_style.notice_bar  → { bg, ink } colours
 *
 * The copy falls back to the latest published notice (or the theme's own ticker
 * items), so a client who never touches it sees exactly what shipped.
 */
export default function AnnouncementBar({ w, items = [], accent = '#1e3a8a', marquee = false }) {
  const controls = getThemeControls(w);
  const { editMode, t } = useSiteInlineEdit(w);
  if (!sectionOn(controls, 'notice_bar')) return null;

  const list = (Array.isArray(items) ? items : [items]).map((v) => String(v || '').trim()).filter(Boolean);
  const fallback = list.join('  •  ');
  const skin = controls?.section_style?.notice_bar || {};
  const bg = skinHex(skin.bg) || accent;
  const ink = skinHex(skin.ink) || '#111';
  const label = t(controls, 'notice_bar_text', fallback);
  if (!label && !fallback) return null;

  // A moving line cannot be clicked, so the editor shows it as one static line
  // while visitors keep the marquee.
  const scrolling = marquee && !editMode;

  const body = scrolling ? (
    <div className="animate-school-marquee">
      {[0, 1].map((dup) => (
        <div key={dup} className="inline-flex items-center shrink-0">
          {list.map((item, i) => (
            <span key={`${dup}-${i}`} className="inline-flex items-center">
              <span className="px-5 tracking-wide">{t(controls, 'notice_bar_text', item)}</span>
              <span className="opacity-45">|</span>
            </span>
          ))}
        </div>
      ))}
    </div>
  ) : (
    <div className="mx-auto max-w-6xl px-4 text-center">{label}</div>
  );

  return (
    <SectionSkin id="notice_bar" skin={skin} primary={accent}>
      <div
        className={`overflow-hidden text-[11px] sm:text-xs font-semibold py-2 ${scrolling ? '' : 'truncate'}`}
        style={{ backgroundColor: bg, color: ink }}
      >
        {body}
      </div>
    </SectionSkin>
  );
}
