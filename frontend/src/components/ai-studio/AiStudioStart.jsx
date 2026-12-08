import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronUp, Loader2, MapPin, Sparkles, Wand2 } from 'lucide-react';
import { siteUspOptions, GENERIC_USP } from '../../lib/siteUsp';
import { sitePrompts } from '../../lib/sitePrompts';

// The studio before the first build: three quick questions instead of a blank
// box. Industry -> what makes you different -> anything else. Everything is a
// chip, so a non-technical client can finish in about ten seconds, and the
// composed brief carries the words AI actually needs (category + USP + city).
const MAX_USP = 2;
// How many industry tiles lead the panel before the searchable catalog.
const SUGGESTED_TILES = 3;

function composeBrief({ noun, city, usps, note }) {
  const clean = String(note || '').trim();
  const cityText = String(city || '').trim();
  let text = clean;
  if (!text) {
    // "A local business in Indore" reads like a real sentence to the model;
    // "Local & Professional in Indore" does not.
    const raw = String(noun || 'local business').trim();
    // Keep acronyms and numbers ("K-12 School", "CBSE School") — lowercasing
    // them produces "k-12 school", which reads like a typo.
    const label = raw
      .split(/\s+/)
      .map((w) => (/[0-9]/.test(w) || /^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase()))
      .join(' ');
    const article = /^[aeiou]/i.test(label) ? 'An' : 'A';
    text = `${article} ${label}${cityText ? ` in ${cityText}` : ''}`;
  } else if (cityText && !new RegExp(cityText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(text)) {
    text = `${text.replace(/[.\s]+$/, '')}, ${cityText}`;
  }
  if (usps.length) text = `${text}. Focused on ${usps.join(' and ')}`;
  return text.slice(0, 900);
}

export default function AiStudioStart({
  recommend,
  loading = false,
  busy = false,
  selectedCategory = '',
  selectedTheme = '',
  onDetect,
  onPickCategory,
  onPickTheme,
  onStart,
  brandName = '',
  // Exact sentence for the missing precondition (plan/lock/limit). When present,
  // the start panel disables Build and states the reason instead of doing nothing.
  blockedNote = '',
}) {
  const [text, setText] = useState('');
  const [usps, setUsps] = useState([]);
  const [customUsp, setCustomUsp] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [otherMode, setOtherMode] = useState(false);
  const [otherText, setOtherText] = useState('');
  const [catQuery, setCatQuery] = useState('');
  const detectTimer = useRef(null);

  const themes = recommend?.themes || [];
  const categories = recommend?.categories || [];
  const detected = recommend?.detected || {};
  const prefill = recommend?.prefill || {};

  useEffect(() => () => clearTimeout(detectTimer.current), []);

  // A confident guess may preselect; anything below the floor stays unselected
  // so the client never publishes under a wrong industry.
  const detectedKey = detected.confident ? detected.key || '' : '';
  const activeCategory = selectedCategory || detectedKey;
  const activeRow = useMemo(
    () => categories.find((c) => c.key === activeCategory) || null,
    [categories, activeCategory]
  );
  const categoryLabel = activeRow?.label || detected.label || '';
  const uspOptions = useMemo(
    () => (activeCategory ? siteUspOptions(activeCategory) : GENERIC_USP),
    [activeCategory]
  );
  // Categories supply their own example, so the box never says "strong sports"
  // to a restaurant.
  const samplePrompt = useMemo(() => {
    const cat = otherMode ? 'local' : activeCategory;
    const city = String(prefill.city || '').trim();
    // Already personalised with brand/city by `sitePrompts`, so never append
    // the city a second time.
    const first =
      sitePrompts(cat, {
        brand: prefill.school_name || '',
        city,
        board: prefill.board || '',
      })[0] || '';
    if (first) return first;
    return city ? `Your business in ${city}` : 'Your business, in one line';
  }, [otherMode, activeCategory, prefill.city, prefill.school_name, prefill.board]);

  const suggestLimit = SUGGESTED_TILES;
  const suggestedCats = useMemo(() => {
    const flagged = categories.filter((c) => c.suggested);
    // No detection yet → lead with the education family, because that is what
    // this product is for; the rest of the catalogue is one click away.
    if (flagged.length) return flagged.slice(0, suggestLimit);
    const edu = categories.filter((c) => c.group === 'Education');
    return (edu.length ? edu : categories).slice(0, suggestLimit);
  }, [categories]);
  const otherCats = useMemo(() => {
    const suggestedKeys = new Set(suggestedCats.map((c) => c.key));
    const q = catQuery.trim().toLowerCase();
    return categories
      .filter((c) => !suggestedKeys.has(c.key))
      .filter(
        (c) =>
          !q ||
          String(c.label || '').toLowerCase().includes(q) ||
          String(c.short || '').toLowerCase().includes(q) ||
          String(c.blurb || '').toLowerCase().includes(q) ||
          String(c.group || '').toLowerCase().includes(q)
      );
  }, [categories, suggestedCats, catQuery]);

  useEffect(() => {
    // Chips belong to a category: switching industry must not keep stale USPs.
    setUsps((prev) => prev.filter((u) => uspOptions.includes(u)));
  }, [uspOptions]);

  function handleChange(value) {
    setText(value);
    clearTimeout(detectTimer.current);
    if (!value.trim()) return;
    // Debounced so typing "coaching institute" does not refetch per keystroke.
    detectTimer.current = setTimeout(() => onDetect?.(value), 550);
  }

  function pickCategory(key) {
    setOtherMode(false);
    onPickCategory?.(key);
  }

  function toggleUsp(value) {
    setUsps((prev) => {
      if (prev.includes(value)) return prev.filter((u) => u !== value);
      if (prev.length >= MAX_USP) return [...prev.slice(1), value];
      return [...prev, value];
    });
  }

  const effectiveCategory = otherMode ? 'local' : activeCategory;
  const chosenUsps = otherMode
    ? (otherText.trim() ? [otherText.trim()] : [])
    : [...usps, customUsp.trim()].filter(Boolean).slice(0, MAX_USP);
  const brief = composeBrief({
    noun: activeRow?.short || categoryLabel || 'business',
    city: prefill.city || '',
    usps: chosenUsps,
    note: text,
  });

  function submit() {
    if (busy || blockedNote || !brief.trim()) return;
    onStart?.(brief.trim(), {
      category: effectiveCategory,
      theme: selectedTheme,
      usp: chosenUsps.join(', '),
    });
  }

  return (
    <div className="flex h-full min-h-[420px] flex-col overflow-y-auto rounded-2xl border border-slate-200 bg-white">
      <div className="mx-auto w-full max-w-xl px-4 py-6 sm:py-8">
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-1 text-[10px] font-black uppercase tracking-widest text-white">
          <Sparkles className="h-2.5 w-2.5" /> AI website studio
        </span>
        <h2 className="mt-3 text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
          What are we building?
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-500">
          Three quick answers. AI writes every page, picks the design and fills the photos for{' '}
          {brandName ? <span className="font-semibold text-slate-700">{brandName}</span> : 'your business'}.
        </p>

        {/* ── 1. Industry ─────────────────────────────────────────────── */}
        <Step
          n={1}
          title="Your industry"
          hint="Changes the words, sections and designs AI uses"
        />
        {/* The server orders the catalogue detected → same family → rest, so this
            row is never a random 6-tile slice of the whole catalog. */}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {suggestedCats.map((c) => (
            <CategoryTile
              key={c.key}
              cat={c}
              active={!otherMode && c.key === activeCategory}
              badge={c.detected ? 'Detected' : ''}
              onPick={pickCategory}
            />
          ))}
        </div>

        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            aria-expanded={showAll}
            className="inline-flex items-center gap-0.5 text-[11px] font-bold text-slate-500 hover:text-slate-900"
          >
            {showAll ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            {suggestedCats.some((c) => c.suggested)
              ? `Other industries (${otherCats.length})`
              : 'Other industries'}
          </button>
          {showAll && (
            <div className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-1.5">
              <input
                value={catQuery}
                onChange={(e) => setCatQuery(e.target.value)}
                placeholder="Search industries — pharmacy, gym, law firm…"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
              />
              <div className="mt-1.5 grid max-h-44 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-3">
                {otherCats.length === 0 ? (
                  <p className="col-span-full px-1 py-2 text-[10px] text-slate-400">
                    No industry matches “{catQuery}”. Use “Something else” and describe it in a sentence.
                  </p>
                ) : (
                  otherCats.map((c) => (
                    <CategoryTile
                      key={c.key}
                      cat={c}
                      compact
                      active={!otherMode && c.key === activeCategory}
                      badge={c.detected ? 'Detected' : ''}
                      onPick={pickCategory}
                    />
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setOtherMode(true);
              onPickCategory?.('local');
            }}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
              otherMode
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-800'
            }`}
          >
            Something else
          </button>
          {loading ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
              <Loader2 className="h-2.5 w-2.5 animate-spin" /> Detecting…
            </span>
          ) : detected.picked || detected.confident ? (
            <span className="min-w-0 truncate text-[10px] font-semibold text-slate-500">
              Detected: <span className="text-slate-900">{detected.label}</span>
              {detected.fallback_designs ? ' · designs from your plan' : ''}
            </span>
          ) : (
            <span className="text-[10px] font-semibold text-slate-400">
              {detected.label || 'Not sure yet — pick one above'}
            </span>
          )}
        </div>
        {otherMode && (
          <input
            value={otherText}
            onChange={(e) => setOtherText(e.target.value)}
            placeholder="e.g. Wedding photography studio"
            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-[12px] text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
          />
        )}

        {/* ── 2. USP ──────────────────────────────────────────────────── */}
        <Step
          n={2}
          title="What makes you the obvious choice?"
          hint={otherMode ? 'One line is enough' : `Pick up to ${MAX_USP} — AI builds the hero and about around it`}
        />
        {!otherMode && (
          <>
            <div className="flex flex-wrap gap-1">
              {uspOptions.map((u) => {
                const active = usps.includes(u);
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => toggleUsp(u)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {active ? <Check className="mr-1 inline h-2.5 w-2.5" /> : null}
                    {u}
                  </button>
                );
              })}
            </div>
            <input
              value={customUsp}
              onChange={(e) => setCustomUsp(e.target.value.slice(0, 60))}
              placeholder="Or type your own advantage"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
          </>
        )}

        {/* ── 3. Anything else ────────────────────────────────────────── */}
        <Step
          n={3}
          title="Anything else we should know?"
          hint="Optional — a sentence about your business is plenty"
        />
        <div className="rounded-2xl border border-slate-300 bg-white shadow-sm focus-within:border-slate-500">
          <textarea
            value={text}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={2}
            placeholder={`e.g. ${samplePrompt}`}
            className="w-full resize-none rounded-2xl bg-transparent px-3.5 py-2.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <div className="flex items-center gap-1.5 px-2.5 pb-2.5">
            {prefill.city ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600">
                <MapPin className="h-2.5 w-2.5" /> {prefill.city}
              </span>
            ) : (
              <span className="text-[10px] font-semibold text-slate-400">Tip: add your city for local SEO</span>
            )}
            <button
              type="button"
              onClick={submit}
              disabled={!brief.trim() || busy || Boolean(blockedNote)}
              className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
              Build my website
            </button>
          </div>
        </div>

        {blockedNote ? (
          <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] font-semibold leading-snug text-amber-800">
            {blockedNote}
          </p>
        ) : null}

        <p className="mt-2 rounded-xl bg-slate-50 px-2.5 py-2 text-[11px] leading-snug text-slate-600">
          <span className="font-bold text-slate-700">AI will write:</span> {brief}
        </p>

        {themes.length > 0 && (
          <>
            <Step n={4} title="Starting design" hint="Optional — AI picks one that fits, and you can swap it free later" />
            <div className="grid gap-1.5 sm:grid-cols-3">
              {themes.map((t) => {
                const active = String(t.id) === String(selectedTheme || '');
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={t.locked}
                    onClick={() => onPickTheme?.(t.id)}
                    title={t.locked ? 'Available on a higher plan' : t.tag || t.label}
                    className={`relative overflow-hidden rounded-xl border p-2 text-left transition disabled:cursor-not-allowed ${
                      active ? 'border-slate-900 ring-2 ring-slate-900/10' : 'border-slate-200 hover:border-slate-400'
                    } ${t.locked ? 'opacity-60' : ''}`}
                  >
                    <span className="flex gap-1">
                      {[t.hex, t.accent, '#ffffff'].filter(Boolean).map((c, i) => (
                        <span
                          key={`${t.id}-${i}`}
                          className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10"
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </span>
                    <span className="mt-1 block truncate text-[11px] font-bold text-slate-800">{t.label}</span>
                    <span className="block truncate text-[9px] text-slate-400">
                      {t.locked ? 'Higher plan' : t.tag || 'Included'}
                    </span>
                    {active && !t.locked && (
                      <span className="absolute right-1.5 top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-slate-900 text-white">
                        <Check className="h-2 w-2" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {prefill.school_name && (
          <p className="mt-3 flex items-center gap-1 text-[10px] text-slate-400">
            <ArrowRight className="h-3 w-3" />
            Details already on file: {prefill.school_name}
            {prefill.city ? `, ${prefill.city}` : ''}
          </p>
        )}
      </div>
    </div>
  );
}

function CategoryTile({ cat, active = false, compact = false, badge = '', onPick }) {
  return (
    <button
      type="button"
      onClick={() => onPick?.(cat.key)}
      className={`rounded-xl border text-left transition ${
        compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
      } ${
        active
          ? 'border-slate-900 bg-slate-900 text-white'
          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
      }`}
    >
      <span className="flex items-center gap-1.5">
        {cat.emoji ? <span className="text-sm leading-none">{cat.emoji}</span> : null}
        <span className={`min-w-0 truncate font-bold ${compact ? 'text-[11px]' : 'text-[12px]'}`}>
          {cat.label}
        </span>
        {badge ? (
          <span
            className={`shrink-0 rounded-full px-1 py-0.5 text-[8px] font-black uppercase tracking-wide ${
              active ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700'
            }`}
          >
            {badge}
          </span>
        ) : null}
        {active && <Check className="ml-auto h-3 w-3 shrink-0" />}
      </span>
      {!compact && (
        <span className={`mt-0.5 block truncate text-[10px] ${active ? 'text-white/70' : 'text-slate-400'}`}>
          {cat.short || cat.blurb || ''}
        </span>
      )}
    </button>
  );
}

function Step({ n, title, hint }) {
  return (
    <div className="mt-6 flex items-start gap-2">
      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[9px] font-black text-white">
        {n}
      </span>
      <div className="min-w-0">
        <p className="text-[12px] font-black tracking-tight text-slate-900">{title}</p>
        {hint ? <p className="text-[10px] leading-snug text-slate-400">{hint}</p> : null}
      </div>
    </div>
  );
}
