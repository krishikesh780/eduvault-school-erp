import { useMemo, useState } from 'react';
import { CalendarDays, Megaphone, Pin, Search } from 'lucide-react';
import { resolveMediaUrl } from '../../api/client';
import { isEduNoticeCategory, noticeCopy, sampleNotices } from '../../lib/noticeCopy';
import { defaultAdmissionNotice } from './AdmissionNoticeBar';

function fmtDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * Split a notice body into display lines — every "• bullet" starts a new line
 * even when the text was saved as one single line.
 */
export function noticeBodyLines(body = '') {
  return String(body || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .flatMap((line) => line.split(/\s*[•·]\s*/))
    .map((line) => line.replace(/^[-–—]\s*/, '').trim())
    .filter(Boolean);
}

/**
 * Shared public notice board used by every theme (exam / result / activity
 * updates — or the vertical's own vocabulary).
 *
 * Super Admin stays in control: `controls.sections.notices === false` hides the
 * board, and every label goes through `controls.labels` / `controls.texts`.
 * Sample notices are only injected for theme previews (`sample`), never on a
 * live site that has no notices yet.
 */
export default function NoticeBoard({
  notices = [],
  pal = {},
  brand = '',
  site = null,
  controls = null,
  copy = null,
  sample = false,
  category: noticeCategory = '',
}) {
  const accent = pal.s600 || '#1e3a8a';
  const accentSoft = pal.s50 || '#eef2ff';
  const accentDark = pal.s800 || '#1e1b4b';
  const [activeCat, setActiveCat] = useState('All');
  const [query, setQuery] = useState('');
  const [openBody, setOpenBody] = useState({});

  const category = String(
    noticeCategory || site?.category || site?.business_category || site?.theme_category || 'school',
  ).toLowerCase();
  const words = useMemo(
    () => ({ ...noticeCopy(category), ...(copy || {}) }),
    [category, copy],
  );
  // Explicit catalog/Theme-Controls override wins, else the resolved built-in
  // wording — never the render host's school defaults (a tax preview must not
  // inherit "Latest Campus Updates" from the tenant whose URL it previews).
  const t = (key, fallback) => {
    if (sample) return fallback;
    const saved = controls?.texts?.[key];
    if (saved && String(saved).trim()) return saved;
    return fallback;
  };
  const headingText = (() => {
    const saved = controls?.labels?.notices_title;
    if (!sample && saved && String(saved).trim()) return saved;
    return words.heading;
  })();

  const rows = useMemo(() => {
    // Theme/portfolio previews show category-native samples; a live site never
    // gets fake notices — it shows the empty state instead.
    const live = Array.isArray(notices) ? notices : [];
    const list = sample ? sampleNotices(category) : live.length ? live : [];
    // The seeded starter notice is a real, client-editable row now — only inject
    // the derived one while the client has not customised it yet.
    const hasOwnAdmission = list.some(
      (n) => n.is_default || (String(n.category || '').toLowerCase() === 'admission' && n.is_pinned),
    );
    // The derived "Admissions Open" row is school wording — only for edu verticals.
    const withDefault =
      site && isEduNoticeCategory(category) && !hasOwnAdmission
        ? [defaultAdmissionNotice(site), ...list]
        : list;
    return [...withDefault].sort((a, b) => {
      if (Boolean(a.is_default) !== Boolean(b.is_default)) return a.is_default ? -1 : 1;
      if (Boolean(a.is_pinned) !== Boolean(b.is_pinned)) return a.is_pinned ? -1 : 1;
      return new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0);
    });
  }, [notices, site, sample, category]);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(rows.map((n) => n.category || 'General')))],
    [rows],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((n) => {
      // Default admission notice is ALWAYS pinned on top — never filtered out.
      if (n.id === 'default-admission-notice') return true;
      const catOk = activeCat === 'All' || (n.category || 'General') === activeCat;
      if (!catOk) return false;
      if (!needle) return true;
      return `${n.title} ${n.body || ''}`.toLowerCase().includes(needle);
    });
  }, [rows, activeCat, query]);

  // Super Admin → Theme Controls → Sections → "Latest campus updates" off.
  if (controls && controls.sections && controls.sections.notices === false) return null;

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      {/* Header band */}
      <div className="rounded-2xl text-white p-6 sm:p-8 shadow-sm" style={{ backgroundColor: accent }}>
        <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-white/80">
          <Megaphone className="w-4 h-4" /> {t('notices_kicker', words.board_label)}
        </p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-black leading-tight">
          {headingText} {brand ? <span className="opacity-70 font-semibold">· {brand}</span> : null}
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-white/80 max-w-2xl">
          {t('notices_intro', words.intro)}
        </p>
        <div className="mt-4 flex flex-col sm:flex-row gap-2 sm:items-center">
          <label className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-white/70" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('notices_search_placeholder', words.search_placeholder)}
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-white/15 placeholder:text-white/60 text-xs text-white border border-white/25 focus:outline-none focus:bg-white/25"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {categories.slice(0, 6).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setActiveCat(c)}
                className="px-3 py-1.5 rounded-full text-[11px] font-bold transition"
                style={
                  activeCat === c
                    ? { backgroundColor: '#fff', color: accentDark }
                    : { backgroundColor: 'rgba(255,255,255,0.15)', color: '#fff' }
                }
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Notice list */}
      {visible.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-neutral-200 bg-white p-10 text-center text-sm text-neutral-500">
          {t('notices_empty', words.empty)}
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {visible.map((n) => {
            const isOpen = openBody[n.id];
            const lines = noticeBodyLines(n.body);
            const long = lines.length > 4 || (n.body || '').length > 220;
            const shown = isOpen || !long ? lines : lines.slice(0, 3);
            return (
              <article
                key={n.id}
                className="rounded-2xl border bg-white overflow-hidden shadow-sm"
                style={{ borderColor: n.is_pinned ? accent : '#e5e7eb' }}
              >
                <div className="flex flex-col sm:flex-row">
                  {n.image_url ? (
                    <img
                      src={resolveMediaUrl(n.image_url)}
                      alt={n.title}
                      className="w-full sm:w-44 h-40 sm:h-auto object-cover shrink-0"
                      loading="lazy"
                    />
                  ) : null}
                  <div className="p-5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full"
                        style={{ backgroundColor: accentSoft, color: accentDark }}
                      >
                        {n.category || 'General'}
                      </span>
                      {n.is_pinned && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                          <Pin className="w-3 h-3" /> Pinned
                        </span>
                      )}
                      {(n.event_date || n.created_at) && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-500">
                          <CalendarDays className="w-3.5 h-3.5" />
                          {fmtDate(n.event_date || n.updated_at || n.created_at)}
                        </span>
                      )}
                    </div>

                    <h2 className="mt-2 text-base sm:text-lg font-bold text-neutral-900 leading-snug">{n.title}</h2>

                    {shown.length > 0 && (
                      <div className="mt-1.5 text-xs sm:text-sm text-neutral-600 leading-relaxed space-y-1">
                        {shown.map((line, li) => (
                          <p key={li} className="flex gap-1.5">
                            <span aria-hidden="true" className="font-black shrink-0" style={{ color: accent }}>•</span>
                            <span className="min-w-0">{line}</span>
                          </p>
                        ))}
                        {long && (
                          <button
                            type="button"
                            onClick={() => setOpenBody((prev) => ({ ...prev, [n.id]: !prev[n.id] }))}
                            className="font-bold hover:underline"
                            style={{ color: accent }}
                          >
                            {isOpen ? 'Show less' : 'Read more'}
                          </button>
                        )}
                      </div>
                    )}

                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
