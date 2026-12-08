import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ExternalLink, LayoutGrid, Loader2, Pencil, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import ThemeLivePreview from './ThemeLivePreview';
import { SkeletonCards } from './ui/Loading';
import { canPreviewOwnSite, resolvePreviewUrl } from '../lib/sitePreview';
import {
  defaultThemeForCategory,
  mergeLiveSamples,
  orderThemesForCategory,
  SITE_SAMPLE_THEMES,
} from '../lib/siteThemes';

// Client theme gallery — mirrors the Super Admin Themes console: category
// chips, debounced search, a page size that keeps the live iframes cheap, and
// one card per shipped design. The client's own business category is selected
// by default and its designs always come first.
const DENSITIES = [6, 12, 24];

const categoryLabel = (key) =>
  String(key || 'school')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

export default function WebsiteThemeGallery({ onSelected, compact = false }) {
  const { school: account } = useAuth();
  const navigate = useNavigate();
  const [site, setSite] = useState(null);
  const [samples, setSamples] = useState(SITE_SAMPLE_THEMES);
  const [current, setCurrent] = useState('');
  const [entitlements, setEntitlements] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyTheme, setBusyTheme] = useState('');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [cat, setCat] = useState('');
  const [show, setShow] = useState(compact ? 6 : 12);
  // Draft tenants need a signed owner token or every card 404s.
  const [previewAuth, setPreviewAuth] = useState(null);
  const [demoSlug, setDemoSlug] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([
      apiFetch('/website/me').catch(() => null),
      apiFetch('/public/website-samples').catch(() => null),
      apiFetch('/billing/me/entitlements').catch(() => null),
      apiFetch('/website/me/preview').catch(() => null),
    ])
      .then(([mine, sampleRes, ent, auth]) => {
        if (!alive) return;
        if (ent) setEntitlements(ent);
        setPreviewAuth(auth || null);
        if (sampleRes?.preview_slug) setDemoSlug(sampleRes.preview_slug);
        setSite(mine || null);
        const cat =
          mine?.category || account?.business_category || 'school';
        const raw = Array.isArray(sampleRes?.samples) ? sampleRes.samples : [];
        const live = raw.length ? mergeLiveSamples(raw) : SITE_SAMPLE_THEMES;
        setSamples(orderThemesForCategory(live, cat));
        const stored = String(mine?.theme_color || '').trim().toLowerCase();
        setCurrent(
          live.some((t) => t.id === stored) ? stored : defaultThemeForCategory(live, cat)
        );
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [account?.business_category]);

  // Debounced search so typing never re-renders 46 live previews per key.
  useEffect(() => {
    const id = setTimeout(() => setTerm(search.trim().toLowerCase()), 250);
    return () => clearTimeout(id);
  }, [search]);

  const myCategory = site?.category || account?.business_category || 'school';
  const myKey = String(myCategory).toLowerCase();
  // `cat` stays empty until the client picks a chip; empty = their own industry.
  // A category with no shipped designs falls back to the full catalogue instead
  // of an empty dead end.
  const ownCount = samples.filter((t) => String(t.category || 'school').toLowerCase() === myKey).length;
  const defaultCat = ownCount ? myKey : 'all';
  const activeCat = cat || defaultCat;
  const allowed = Array.isArray(entitlements?.allowed_themes) ? entitlements.allowed_themes : null;
  const themeLocked = (id) => Boolean(allowed) && !allowed.includes(id);

  const categories = useMemo(() => {
    const counts = new Map();
    samples.forEach((t) => {
      const key = String(t.category || 'school').toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const mine = String(myCategory).toLowerCase();
    const rows = counts.get(mine)
      ? [{ id: mine, label: categoryLabel(mine), count: counts.get(mine) }]
      : [];
    [...counts.entries()]
      .filter(([key]) => key !== mine)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .forEach(([key, count]) => rows.push({ id: key, label: categoryLabel(key), count }));
    return rows;
  }, [samples, myCategory]);

  const visible = useMemo(() => {
    const mine = String(myCategory).toLowerCase();
    return samples.filter((t) => {
      const key = String(t.category || 'school').toLowerCase();
      if (activeCat !== 'all' && key !== activeCat) return false;
      if (!term) return true;
      return `${t.label || ''} ${t.tag || ''} ${t.desc || ''} ${key} #${t.theme_no || ''}`.toLowerCase().includes(term);
    }).sort((a, b) => {
      if (activeCat === 'all') {
        const aMine = String(a.category || 'school').toLowerCase() === mine ? 0 : 1;
        const bMine = String(b.category || 'school').toLowerCase() === mine ? 0 : 1;
        if (aMine !== bMine) return aMine - bMine;
      }
      return 0;
    });
  }, [samples, activeCat, term, myCategory]);

  const shown = visible.slice(0, show);

  // Never build an iframe src straight from `public_path`: a draft site 404s on
  // the public route and a tenant with no site row has no slug at all. The
  // resolver sends drafts a signed owner token and no-site tenants a published
  // demo site instead.
  const previewUrl = (themeId) =>
    resolvePreviewUrl({
      site,
      owner: previewAuth,
      demoSlug,
      category: myCategory,
      themeId,
      own: canPreviewOwnSite(site, previewAuth),
    });

  async function chooseTheme(themeId) {
    if (themeId === current) return;
    if (themeLocked(themeId)) {
      toast.error(`This design is not included in your ${entitlements?.plan?.name || 'current'} plan.`);
      return;
    }
    setBusyTheme(themeId);
    try {
      const res = await apiFetch('/website/me/content', {
        method: 'PUT',
        body: JSON.stringify({ theme_color: themeId }),
      });
      setCurrent(themeId);
      if (res?.website) setSite((prev) => ({ ...(prev || {}), ...res.website }));
      onSelected?.(themeId);
      toast.success('Design applied — live on your website');
    } catch (err) {
      toast.error(err.message || 'Could not change design');
    } finally {
      setBusyTheme('');
    }
  }

  function editTheme(themeId) {
    if (themeLocked(themeId)) {
      toast.error(`This design is not included in your ${entitlements?.plan?.name || 'current'} plan.`);
      return;
    }
    if (entitlements && !entitlements?.features?.site_editor) {
      toast.error(`The advanced site editor is not included in ${entitlements?.plan?.name || 'your current plan'}.`);
      return;
    }
    navigate(`/website/edit?theme=${encodeURIComponent(themeId)}`);
  }

  const filtersActive = Boolean(term) || activeCat !== defaultCat;
  function clearFilters() {
    setSearch('');
    setTerm('');
    setCat('');
  }

  if (loading) {
    return <SkeletonCards count={6} />;
  }

  return (
    <div className="space-y-3">
      {/* Toolbar: search + category chips + density */}
      <div className="rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[190px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearch('');
                  setTerm('');
                }
              }}
              placeholder="Search designs by name, style or industry…"
              className="w-full pl-8 pr-7 py-1.5 text-[11px] border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-brand-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setTerm('');
                }}
                title="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap">
            {visible.length} of {samples.length} designs
          </span>
          <div className="flex items-center gap-1">
            <span className="text-[10px] font-semibold text-slate-400">Show</span>
            {DENSITIES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setShow(n)}
                className={`px-1.5 py-1 rounded-md text-[10px] font-bold border ${
                  show === n
                    ? 'bg-brand-600 border-brand-600 text-white'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCat('all')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold border ${
              activeCat === 'all'
                ? 'bg-slate-900 border-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <LayoutGrid className="w-3 h-3" /> All · {samples.length}
          </button>
          {categories.map((row) => {
            const active = activeCat === row.id;
            const isMine = row.id === myKey;
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => setCat(row.id)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold border ${
                  active
                    ? 'bg-brand-600 border-brand-600 text-white'
                    : isMine
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {isMine ? 'My category' : row.label}
                <span className={active ? 'text-white/70' : 'text-slate-400'}>· {row.count}</span>
              </button>
            );
          })}
          {filtersActive && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
            >
              <X className="w-3 h-3" /> Clear
            </button>
          )}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center">
          <p className="text-sm font-bold text-slate-800">No design matches these filters</p>
          <p className="mt-1 text-xs text-slate-500">Try another industry or clear the search.</p>
          <button
            type="button"
            onClick={clearFilters}
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
          >
            <X className="w-3 h-3" /> Clear filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 sm:gap-3">
          {shown.map((tpl) => {
            const active = tpl.id === current;
            const locked = themeLocked(tpl.id);
            const isMine = String(tpl.category || 'school').toLowerCase() === String(myCategory).toLowerCase();
            const href = previewUrl(tpl.id);
            return (
              <div
                key={tpl.id}
                className={`rounded-2xl border-2 bg-white overflow-hidden transition-all ${
                  active ? 'border-brand-600 ring-2 ring-brand-100' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="relative bg-slate-100 border-b border-slate-200 overflow-hidden">
                  {href ? (
                    <ThemeLivePreview src={href} title={`${tpl.label} live preview`} height={640} />
                  ) : (
                    <div className="aspect-[16/9] flex items-center justify-center text-[11px] text-slate-400">
                      Preview unavailable right now
                    </div>
                  )}
                  <div className="absolute top-2 left-2 flex items-center gap-1.5 z-10">
                    <span className="w-3 h-3 rounded-full ring-2 ring-white shadow" style={{ backgroundColor: tpl.hex }} />
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 text-[9px] font-black tracking-wide text-white backdrop-blur">
                      #{tpl.theme_no || tpl.id}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-900/80 text-[9px] font-bold uppercase tracking-wide text-white backdrop-blur">
                      {categoryLabel(tpl.category)}
                    </span>
                    {isMine && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500 text-[9px] font-black uppercase tracking-wide text-white">
                        Your category
                      </span>
                    )}
                  </div>
                  {active && (
                    <span className="absolute top-2 right-2 z-10 px-2 py-0.5 rounded-full bg-brand-600 text-[10px] font-bold text-white shadow">
                      Selected
                    </span>
                  )}
                  {!active && locked && (
                    <span className="absolute top-2 right-2 z-10 px-2 py-0.5 rounded-full bg-slate-700 text-[10px] font-bold text-white shadow">
                      Plan
                    </span>
                  )}
                </div>

                <div className="px-3 pt-2 pb-1.5">
                  <div className="text-xs font-black text-slate-900 truncate">{tpl.label}</div>
                  <div className="text-[10px] text-slate-500 truncate">{tpl.tag || tpl.desc || ''}</div>
                </div>

                <div className="flex items-center gap-1.5 px-2 pb-2.5">
                  <a
                    href={href || '#'}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => !href && e.preventDefault()}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-50 ${
                      href ? '' : 'opacity-40 pointer-events-none'
                    }`}
                  >
                    <ExternalLink className="w-3 h-3" /> View
                  </a>
                  <button
                    type="button"
                    onClick={() => editTheme(tpl.id)}
                    disabled={locked}
                    title={locked ? 'Upgrade to unlock this design' : 'Edit this design'}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Pencil className="w-3 h-3" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => chooseTheme(tpl.id)}
                    disabled={locked || busyTheme === tpl.id}
                    className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold disabled:opacity-40 ${
                      active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {busyTheme === tpl.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : active ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : null}
                    {active ? 'Selected' : locked ? 'Locked' : 'Choose'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {visible.length > shown.length && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setShow((n) => n + 12)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Show {Math.min(12, visible.length - shown.length)} more designs
          </button>
        </div>
      )}
    </div>
  );
}
