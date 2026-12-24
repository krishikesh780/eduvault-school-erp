import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Blocks,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  FlaskConical,
  Loader2,
  MonitorPlay,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { resolveFeatureIcon } from '../lib/featureIcons';
import { SkeletonPanel } from '../components/ui/Loading';

const STAGE_TONE = {
  live: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  testing: 'bg-amber-50 text-amber-800 border-amber-200',
  draft: 'bg-slate-100 text-slate-600 border-slate-200',
};

function previewHref(moduleKey, category) {
  const base = `/preview/start/${moduleKey}`;
  return category ? `${base}?category=${encodeURIComponent(category)}` : base;
}

function PluginSection({ title, hint, items, category }) {
  return (
    <div className="space-y-2">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wide text-[#1D2B4F]">{title}</div>
        <p className="text-[10px] text-gray-400">{hint}</p>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        {items.map((p) => (
          <PluginCard key={p.module_key} p={p} category={category} />
        ))}
      </div>
    </div>
  );
}

function PluginCard({ p, category = '' }) {
  const Icon = resolveFeatureIcon(p.icon);
  const health = healthOf(p.last_test);
  const HealthIcon = health.icon;
  return (
    <Link
      to={`/admin/plugins/${p.module_key}${category ? `?category=${encodeURIComponent(category)}` : ''}`}
      className="group rounded-2xl border border-orange-100 bg-white p-4 hover:border-[#EE6330] hover:shadow-sm transition"
    >
      <div className="flex items-start gap-3">
        <span className="w-9 h-9 rounded-xl bg-orange-50 text-[#EE6330] flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-bold text-[#1D2B4F] truncate">{p.label}</h3>
            <span className="text-[9px] uppercase font-semibold px-1.5 py-0.5 rounded bg-slate-50 text-slate-400">
              {p.group_label}
            </span>
            {!p.is_active ? (
              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-50 text-rose-600">
                off
              </span>
            ) : null}
          </div>
          <p className="text-[11px] text-gray-500 line-clamp-2 mt-0.5">{p.summary}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span
              className={`text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${
                STAGE_TONE[p.stage] || STAGE_TONE.draft
              }`}
            >
              {p.stage}
            </span>
            <span className={`inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.5 rounded ${health.tone}`}>
              <HealthIcon className="w-3 h-3" /> {health.label}
            </span>
            {p.has_form ? (
              <span className="inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                <ClipboardList className="w-3 h-3" /> Form
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-50 text-slate-500">
              <Users className="w-3 h-3" /> {p.clients_enabled} client(s)
            </span>
            {!p.has_manifest ? (
              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                no contract
              </span>
            ) : null}
            {!category && p.categories.length > 1
              ? p.categories
                  .slice(0, 2)
                  .map((c) => (
                    <span key={c.key} className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-50 text-slate-500">
                      {c.emoji ? `${c.emoji} ` : ''}
                      {c.label}
                    </span>
                  ))
              : null}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0 mt-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              window.open(previewHref(p.module_key, category), '_blank', 'noopener');
            }}
            title={
              category
                ? `Open this module in the ${category} sandbox client app`
                : 'Open the real client app for this vertical, signed in as its sandbox QA tenant'
            }
            className="inline-flex items-center gap-1 rounded-lg border border-[#1D2B4F]/20 bg-[#1D2B4F] px-2 py-1 text-[9px] font-bold text-white hover:bg-[#111C3A]"
          >
            <MonitorPlay className="w-3 h-3" /> Run
          </button>
          <ChevronRight className="w-4 h-4 text-gray-300 group-hover:text-[#EE6330]" />
        </div>
      </div>
    </Link>
  );
}

function healthOf(lastTest) {
  if (!lastTest) return { tone: 'bg-slate-100 text-slate-500', label: 'Not tested', icon: FlaskConical };
  if (lastTest.status === 'ready') {
    return {
      tone: 'bg-emerald-50 text-emerald-700',
      label: `${lastTest.passed}/${lastTest.total} passed`,
      icon: CheckCircle2,
    };
  }
  return {
    tone: 'bg-amber-50 text-amber-800',
    label: `${lastTest.passed}/${lastTest.total} passed`,
    icon: AlertTriangle,
  };
}

/** One vertical in the left rail: label, module count and the module names. */
function VerticalRailItem({ active, emoji, label, count, modules, hint, onClick }) {
  const summary = hint || (modules.length > 0
    ? `${modules.slice(0, 4).join(' · ')}${modules.length > 4 ? ` · +${modules.length - 4}` : ''}`
    : 'No modules yet');
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left rounded-xl border px-2.5 py-2 transition ${
        active
          ? 'border-[#EE6330] bg-orange-50/70'
          : 'border-transparent hover:border-orange-200 hover:bg-orange-50/40'
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span className="text-sm leading-none">{emoji || '•'}</span>
        <span className={`text-[11px] font-bold truncate ${active ? 'text-[#B4501F]' : 'text-[#1D2B4F]'}`}>
          {label}
        </span>
        <span
          className={`ml-auto shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
            active ? 'bg-[#EE6330] text-white' : 'bg-slate-100 text-slate-500'
          }`}
        >
          {count}
        </span>
      </div>
      {modules.length > 0 || hint ? (
        <div className="mt-1 text-[9px] leading-snug text-gray-400 line-clamp-2">{summary}</div>
      ) : (
        <div className="mt-1 text-[9px] text-gray-300">No modules yet</div>
      )}
    </button>
  );
}

export default function AdminPluginsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category) qs.set('category', category);
      if (q.trim()) qs.set('q', q.trim());
      const res = await apiFetch(`/plugins/admin/registry${qs.toString() ? `?${qs}` : ''}`);
      setData(res);
    } catch (err) {
      toast.error(err.message || 'Could not load the plugin registry');
    } finally {
      setLoading(false);
    }
  }, [category, q]);

  useEffect(() => {
    const timer = setTimeout(load, 220);
    return () => clearTimeout(timer);
  }, [load]);

  const items = data?.items || [];
  const parentItems = items.filter((p) => p.is_parent);
  const categoryItems = items.filter((p) => !p.is_parent);
  const categories = data?.categories || [];
  const activeCategory = categories.find((c) => c.key === category);

  // Sandbox sites are never published, so the link is a signed preview minted
  // on click. The tab is opened first or the browser blocks it as a popup.
  async function viewSandboxSite(key) {
    const tab = window.open('', '_blank');
    try {
      const res = await apiFetch(`/plugins/admin/sandbox/${encodeURIComponent(key)}/site-preview`);
      if (tab) {
        tab.opener = null;
        tab.location.replace(res.preview_url);
      } else {
        window.location.assign(res.preview_url);
      }
    } catch (err) {
      if (tab) tab.close();
      toast.error(err.message || 'Could not open the sandbox site');
    }
  }

  const totals = useMemo(() => {
    const live = items.filter((i) => i.stage === 'live').length;
    const attention = items.filter((i) => i.last_test && i.last_test.status !== 'ready').length;
    const untested = items.filter((i) => !i.last_test).length;
    const withForm = items.filter((i) => i.has_form).length;
    return { live, attention, untested, withForm };
  }, [items]);

  return (
    <div className="p-5 max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#1D2B4F] flex items-center gap-2">
            <Blocks className="w-5 h-5 text-[#EE6330]" /> Plugins &amp; Modules
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Pick a vertical, open a module, fill its form in the sandbox — then assign it to real clients.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-orange-200 bg-white text-xs font-semibold text-[#1D2B4F] hover:bg-orange-50"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Live plugins', value: totals.live },
          { label: 'Need attention', value: totals.attention },
          { label: 'Never tested', value: totals.untested },
          { label: 'With test form', value: totals.withForm },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-orange-100 bg-white p-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{s.label}</div>
            <div className="text-lg font-bold text-[#1D2B4F] mt-0.5">{s.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[230px_1fr] gap-3 items-start">
        {/* Vertical rail: business category -> module count -> module names */}
        <aside className="md:sticky md:top-4 rounded-2xl border border-orange-100 bg-white p-2 space-y-1">
          <div className="px-1.5 pb-1 text-[9px] font-bold uppercase tracking-wide text-gray-400">
            Business verticals
          </div>
          <VerticalRailItem
            active={category === ''}
            emoji="🗂"
            label="All verticals"
            count={data?.total ?? items.length}
            modules={[]}
            hint="Every business category"
            onClick={() => setCategory('')}
          />
          <div className="max-h-[52vh] md:max-h-[calc(100vh-18rem)] overflow-y-auto space-y-0.5 pr-0.5">
            {categories.map((c) => (
              <VerticalRailItem
                key={c.key}
                active={category === c.key}
                emoji={c.emoji}
                label={c.label}
                count={c.count}
                modules={(c.modules || []).map((m) => m.label)}
                onClick={() => setCategory(category === c.key ? '' : c.key)}
              />
            ))}
          </div>
        </aside>

        <section className="space-y-3 min-w-0">
          <div className="rounded-2xl border border-orange-100 bg-white p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-[#1D2B4F]">
                {activeCategory ? `${activeCategory.emoji || ''} ${activeCategory.label}` : 'All verticals'}
                <span className="ml-1.5 font-normal text-gray-400">
                  {items.length} module(s){q ? ` matching “${q}”` : ''}
                </span>
              </div>
              {category ? (
                <button
                  type="button"
                  onClick={() => setCategory('')}
                  className="text-[10px] font-semibold text-gray-500 hover:text-[#1D2B4F]"
                >
                  Clear filter
                </button>
              ) : null}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 w-4 h-4 text-gray-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search plugin, module key or capability…"
                className="w-full rounded-xl border border-gray-200 pl-8 pr-3 py-2 text-xs text-[#1D2B4F] outline-none focus:border-[#EE6330]"
              />
            </div>
            {activeCategory ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] text-slate-600">
                    Manual test uses this vertical&apos;s sandbox client app. Real clients stay untouched.
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => window.open(`/preview/sandbox/${encodeURIComponent(activeCategory.key)}`, '_blank', 'noopener')}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#1D2B4F]/20 bg-[#1D2B4F] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#111C3A]"
                    >
                      <MonitorPlay className="w-3 h-3" /> Open {activeCategory.label} sandbox
                    </button>
                    <button
                      type="button"
                      onClick={() => viewSandboxSite(activeCategory.key)}
                      title="Private preview link for Super Admin; the sandbox site is not published"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      <ExternalLink className="w-3 h-3" /> View sandbox site
                    </button>
                  </div>
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {[...parentItems, ...categoryItems].map((p) => (
                    <li key={p.module_key} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1">
                      <span className="text-[11px] font-semibold text-[#1D2B4F] truncate">{p.label}</span>
                      <button
                        type="button"
                        onClick={() => window.open(previewHref(p.module_key, activeCategory.key), '_blank', 'noopener')}
                        className="inline-flex items-center gap-1 rounded-md border border-[#1D2B4F]/20 bg-[#1D2B4F] px-1.5 py-0.5 text-[9px] font-bold text-white"
                      >
                        <MonitorPlay className="w-3 h-3" /> Run
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {loading && !data ? (
            <SkeletonPanel lines={6} />
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-orange-200 bg-white p-10 text-center text-xs text-gray-500">
              No plugin matches this filter.
            </div>
          ) : (
            <div className="space-y-4">
              {parentItems.length > 0 ? (
                <PluginSection
                  title="Parent modules"
                  hint="Every business category — Overview, My Website, Announcements, Lead / Enquiry, Staff & Roles."
                  items={parentItems}
                  category={category}
                />
              ) : null}
              {categoryItems.length > 0 ? (
                <PluginSection
                  title={activeCategory ? `${activeCategory.label} modules` : 'Category modules'}
                  hint="Vertical ERP modules that ship only for the matching business category."
                  items={categoryItems}
                  category={category}
                />
              ) : activeCategory ? (
                <p className="rounded-2xl border border-dashed border-orange-200 bg-white px-4 py-3 text-xs text-gray-500">
                  {activeCategory.label} uses the parent modules only. No extra vertical modules ship for this category.
                </p>
              ) : null}
            </div>
          )}
        </section>
      </div>

      <p className="text-[10px] text-gray-400">
        Vertical membership comes from the business-category catalog, so a new module appears here automatically.
        Contracts and test forms live in <code>backend/app/core/plugin_registry.py</code>.
      </p>
    </div>
  );
}
