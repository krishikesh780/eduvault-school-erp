import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ExternalLink,
  Globe,
  Home,
  Inbox,
  IndianRupee,
  Layers,
  Mail,
  MessageCircleQuestion,
  MessageSquareQuote,
  MonitorPlay,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import ThemeLivePreview from '../components/ThemeLivePreview';
import { useAuth } from '../context/AuthContext';
import { applyPlatformTheme } from '../lib/brandTheme';
import { refreshBrandName, setBrandName } from '../lib/brandName';
import { DEFAULT_SAAS_SITE_CONTENT, mergeSaasSiteContent } from '../lib/saasSiteDefaults';
import { categoryLabelFor, useCatalog } from '../lib/catalog';
import { SkeletonPanel } from '../components/ui/Loading';
import { siteHref } from '../lib/siteRoutes';
import AdminSaasSectionsPanel from './AdminSaasSectionsPanel';
import PlanCard from '../components/billing/PlanCard';
import { previewPlan } from '../lib/planCard';

const TABS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'sections', label: 'Sections', icon: Layers },
  { id: 'features', label: 'Features', icon: Layers },
  { id: 'websites', label: 'Portfolio', icon: Globe },
  { id: 'pricing', label: 'Pricing', icon: IndianRupee },
  { id: 'live_demo', label: 'Clients', icon: MonitorPlay },
  { id: 'reviews', label: 'Reviews', icon: MessageSquareQuote },
  { id: 'faqs', label: 'FAQ', icon: MessageCircleQuestion },
  { id: 'contact', label: 'Contact', icon: Mail },
];

const LEAD_STATUSES = ['new', 'contacted', 'demo_done', 'closed'];
const FEATURED_PAGE_SIZE = 12;

function Input({ label, value, onChange, placeholder = '' }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-[#1D2B4F]">{label}</span>
      <input
        type="text"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
      />
    </label>
  );
}

function TextArea({ label, value, onChange, rows = 2 }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-[#1D2B4F]">{label}</span>
      <textarea
        rows={rows}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
      />
    </label>
  );
}

const CYCLE_LABELS = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  half_yearly: 'Half-yearly',
  yearly: 'Yearly',
  one_time: 'One-time',
};

const planDraft = (plan) => ({
  name: plan.name || '',
  description: plan.description || '',
  price: plan.custom_price ? '' : String(plan.price ?? ''),
  billing_cycle: plan.billing_cycle || 'monthly',
  features: (plan.features || []).join('\n'),
  not_included: (plan.not_included || []).join('\n'),
  custom_price: Boolean(plan.custom_price),
  is_active: Boolean(plan.is_active),
  is_public: Boolean(plan.is_public),
  is_featured: Boolean(plan.is_featured),
  sort_order: Number(plan.sort_order || 100),
});

const bulletLines = (value) =>
  String(value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** One pricing card → inline edit + delete, straight from the website console. */
function PlanEditorRow({ plan, onChanged }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(() => planDraft(plan));
  // Same server card the published grid draws, so the editor cannot preview a
  // list the live page would never render.
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    setDraft(planDraft(plan));
  }, [plan]);

  const patch = (next) => setDraft((prev) => ({ ...prev, ...next }));

  const previewKey = JSON.stringify([
    draft.name,
    draft.description,
    draft.price,
    draft.custom_price,
    draft.billing_cycle,
    draft.features,
    draft.not_included,
  ]);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      apiFetch('/admin/billing/plans/preview', {
        method: 'POST',
        body: JSON.stringify({
          code: plan.code,
          name: draft.name,
          description: draft.description,
          price: draft.custom_price ? null : Number(draft.price || 0),
          billing_cycle: draft.billing_cycle,
          custom_price: Boolean(draft.custom_price),
          features: bulletLines(draft.features),
          not_included: bulletLines(draft.not_included),
          limits: plan.limits || {},
        }),
        signal: controller.signal,
      })
        .then((res) => setPreview(res))
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, previewKey]);

  async function save() {
    setBusy(true);
    try {
      await apiFetch(`/admin/billing/plans/${plan.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: draft.name,
          description: draft.description,
          price: draft.custom_price ? null : Number(draft.price || 0),
          billing_cycle: draft.billing_cycle,
          features: bulletLines(draft.features),
          not_included: bulletLines(draft.not_included),
          custom_price: draft.custom_price,
          is_featured: draft.is_featured,
          is_active: draft.is_active,
          is_public: draft.is_public,
          sort_order: draft.sort_order,
        }),
      });
      toast.success(`${draft.name} updated on /site`);
      setOpen(false);
      onChanged?.();
    } catch (err) {
      toast.error(err.message || 'Could not update the plan');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete the "${plan.name}" plan? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/billing/plans/${plan.id}`, { method: 'DELETE' });
      toast.success('Plan deleted');
      onChanged?.();
    } catch (err) {
      toast.error(err.message || 'Could not delete the plan');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-center gap-3 p-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-xs font-bold text-[#1D2B4F]">
            <span className="truncate">{plan.name}</span>
            <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">
              {plan.code}
            </span>
            {plan.is_featured && (
              <span className="shrink-0 rounded-full bg-orange-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#EE6330]">
                Featured
              </span>
            )}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-gray-500">
            {plan.custom_price ? 'Custom pricing' : `₹${Number(plan.price || 0).toLocaleString('en-IN')}`}
            {' · '}
            {(plan.features || []).length} bullets
            {' · '}
            {plan.is_public ? 'on /site' : 'hidden'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="shrink-0 rounded-lg border border-orange-200 px-2.5 py-1.5 text-[11px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
        >
          {open ? 'Close' : 'Edit'}
        </button>
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          title="Delete plan"
          className="shrink-0 rounded-lg border border-rose-200 p-1.5 text-rose-500 hover:bg-rose-50 disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 p-3">
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
              Live card preview
            </div>
            <PlanCard
              variant="preview"
              plan={previewPlan(
                {
                  name: draft.name,
                  description: draft.description,
                  price: Number(draft.price || 0),
                  custom_price: draft.custom_price,
                  billing_cycle: draft.billing_cycle,
                  billing_cycle_label: CYCLE_LABELS[draft.billing_cycle] || 'Monthly',
                  is_featured: draft.is_featured,
                  is_active: draft.is_active,
                },
                preview,
              )}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input label="Plan name" value={draft.name} onChange={(v) => patch({ name: v })} />
            <Input
              label="Price (₹ / cycle)"
              value={draft.price}
              onChange={(v) => patch({ price: v.replace(/[^\d.]/g, '') })}
            />
            <label className="block">
              <span className="text-xs font-semibold text-[#1D2B4F]">Billing cycle</span>
              <select
                value={draft.billing_cycle}
                onChange={(e) => patch({ billing_cycle: e.target.value })}
                className="mt-1 w-full rounded-xl border border-orange-200/80 bg-white px-3 py-2 text-sm text-[#1D2B4F] focus:border-[#F59E0B] focus:outline-none"
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>
          </div>
          <TextArea
            label="Card line (keep it to one sentence)"
            value={draft.description}
            onChange={(v) => patch({ description: v })}
            rows={2}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextArea
              label="Included · one per line"
              value={draft.features}
              onChange={(v) => patch({ features: v })}
              rows={5}
            />
            <TextArea
              label="Not included · one per line"
              value={draft.not_included}
              onChange={(v) => patch({ not_included: v })}
              rows={5}
            />
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#1D2B4F]">
            {[
              ['custom_price', 'Custom pricing'],
              ['is_featured', 'Featured'],
              ['is_public', 'Show on /site'],
              ['is_active', 'Active'],
            ].map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={Boolean(draft[key])}
                  onChange={(e) => patch({ [key]: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#EE6330]"
                />
                {label}
              </label>
            ))}
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-3.5 py-2 text-[11px] font-bold text-white disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {busy ? 'Saving…' : 'Save plan'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Create a new plan card (the /site pricing grid reads these rows). */
function AddPlanForm({ onCreated }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(() => planDraft({ billing_cycle: 'monthly', price: '' }));
  const patch = (next) => setDraft((prev) => ({ ...prev, ...next }));

  async function create() {
    if (!draft.name.trim()) {
      toast.error('Plan name is required.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/admin/billing/plans', {
        method: 'POST',
        body: JSON.stringify({
          name: draft.name,
          description: draft.description,
          price: draft.custom_price ? null : Number(draft.price || 0),
          billing_cycle: draft.billing_cycle,
          features: bulletLines(draft.features),
          not_included: bulletLines(draft.not_included),
          custom_price: draft.custom_price,
          is_featured: draft.is_featured,
          is_active: true,
          is_public: true,
          sort_order: Number(draft.sort_order || 100),
        }),
      });
      toast.success(`${draft.name} added to /site`);
      setDraft(planDraft({ billing_cycle: 'monthly', price: '' }));
      setOpen(false);
      onCreated?.();
    } catch (err) {
      toast.error(err.message || 'Could not create the plan');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 px-3 py-2 text-[11px] font-bold text-[#EE6330] hover:bg-[#FFF7ED]"
      >
        <Plus className="h-3.5 w-3.5" /> Add plan
      </button>
    );
  }

  return (
    <div className="w-full space-y-3 rounded-xl border border-orange-200 bg-[#FFFDF9] p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input label="Plan name" value={draft.name} onChange={(v) => patch({ name: v })} />
        <Input
          label="Price (₹ / cycle)"
          value={draft.price}
          onChange={(v) => patch({ price: v.replace(/[^\d.]/g, '') })}
        />
        <label className="block">
          <span className="text-xs font-semibold text-[#1D2B4F]">Billing cycle</span>
          <select
            value={draft.billing_cycle}
            onChange={(e) => patch({ billing_cycle: e.target.value })}
            className="mt-1 w-full rounded-xl border border-orange-200/80 bg-white px-3 py-2 text-sm text-[#1D2B4F] focus:border-[#F59E0B] focus:outline-none"
          >
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
            <option value="yearly">Yearly</option>
          </select>
        </label>
      </div>
      <TextArea
        label="Card line"
        value={draft.description}
        onChange={(v) => patch({ description: v })}
        rows={2}
      />
      <TextArea
        label="Included · one per line"
        value={draft.features}
        onChange={(v) => patch({ features: v })}
        rows={4}
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={create}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-3.5 py-2 text-[11px] font-bold text-white disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" /> {busy ? 'Creating…' : 'Create plan'}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-600 hover:bg-white"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export default function AdminSaasSitePage() {  const { school, hasPermission } = useAuth();
  const { items: catalogItems } = useCatalog();
  const [activeTab, setActiveTab] = useState('home');
  const [content, setContent] = useState(() => mergeSaasSiteContent(DEFAULT_SAAS_SITE_CONTENT));
  const [leads, setLeads] = useState([]);
  const [updatedAt, setUpdatedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [liveSamples, setLiveSamples] = useState({ samples: [], portals: [] });
  const [portfolioCat, setPortfolioCat] = useState('');
  // Trust-strip picker controls (search / category / page) — scales to 100s.
  const [featuredQuery, setFeaturedQuery] = useState('');
  const [featuredCat, setFeaturedCat] = useState('');
  const [featuredPage, setFeaturedPage] = useState(0);
  const [plans, setPlans] = useState([]);
  // Editable plan rows (admin view) — null until the first successful fetch.
  const [planRows, setPlanRows] = useState(null);
  // The landing page is registered as a Website Theme; this is that same record,
  // so Super Admin sees one source of truth in both consoles.
  const [platformTheme, setPlatformTheme] = useState(null);

  // Design Portfolio — dynamic for every business category (School, Coaching,
  // University, Digital Marketing, Real Estate, Pharmacy, Pathology, Tax, Gym,
  // Hospital). Same API the public landing page renders.
  const portfolioCategories = (liveSamples.categories || []).filter(
    (c) => (c.themes?.length || 0) + (c.clients?.length || 0) > 0
  );
  const activePortfolioCat =
    portfolioCategories.find((c) => c.key === portfolioCat) || portfolioCategories[0] || null;
  const activeCategoryThemes = activePortfolioCat?.themes || [];
  const activeCategoryClients = activePortfolioCat?.clients || [];
  const relatedClients = (liveSamples.portfolio || []).length
    ? liveSamples.portfolio
    : liveSamples.schools || [];
  // Home trust strip picker. Source = every client with a live site (not just
  // the portfolio-visible ones), so a brand-new client can be starred too.
  // At 100+ clients the list is searched, filtered and paged — never one wall.
  const allClientRows = (liveSamples.schools || []).filter((c) => c.slug);
  const featuredClients = [...allClientRows].sort(
    (a, b) =>
      Number(a.featured_rank || 0) - Number(b.featured_rank || 0) ||
      String(a.name || '').localeCompare(String(b.name || ''))
  );
  const pickerRows = featuredClients.filter((c) => {
    if (featuredCat && (c.category || 'school') !== featuredCat) return false;
    const q = featuredQuery.trim().toLowerCase();
    if (!q) return true;
    return `${c.name || ''} ${c.city || ''} ${c.category || ''}`.toLowerCase().includes(q);
  });
  const pickerPages = Math.max(1, Math.ceil(pickerRows.length / FEATURED_PAGE_SIZE));
  const pickerPageSafe = Math.min(featuredPage, pickerPages - 1);
  const pickerSlice = pickerRows.slice(
    pickerPageSafe * FEATURED_PAGE_SIZE,
    pickerPageSafe * FEATURED_PAGE_SIZE + FEATURED_PAGE_SIZE
  );
  const featuredCount = allClientRows.filter((c) => Number(c.featured_rank) > 0).length;
  const setFeaturedRank = async (client, rank) => {
    try {
      await apiFetch(`/website/admin/clients/${client.id}/portfolio`, {
        method: 'PUT',
        body: JSON.stringify({ featured_rank: rank, ...(rank ? { visible: true } : {}) }),
      });
      const res = await apiFetch('/public/website-samples');
      if (res) setLiveSamples(res);
      toast.success(rank ? `${client.name} → slot ${rank}` : `${client.name} removed from strip`);
    } catch (err) {
      toast.error(err.message || 'Could not update the trust strip');
    }
  };

  const loadPlans = async () => {
    try {
      const res = await apiFetch('/admin/billing/plans');
      setPlanRows(Array.isArray(res?.plans) ? res.plans : []);
    } catch {
      // No billing permission → show the public set read-only instead.
      setPlanRows(null);
    }
  };

  useEffect(() => {
    if (!hasPermission('platform.websites.manage')) return;
    let alive = true;
    apiFetch('/public/website-samples')
      .then((res) => {
        if (alive && res) setLiveSamples(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [school?.role]);

  useEffect(() => {
    if (!hasPermission('platform.websites.manage')) return;
    let alive = true;
    Promise.all([
      apiFetch('/website/admin/saas-site'),
      apiFetch('/website/admin/demo-requests'),
      apiFetch('/public/plans').catch(() => ({ plans: [] })),
    ])
      .then(([siteRes, leadRes, planRes]) => {
        if (!alive) return;
        setContent(mergeSaasSiteContent(siteRes?.content));
        setUpdatedAt(siteRes?.updated_at || '');
        setPlatformTheme(siteRes?.theme || null);
        setLeads(leadRes?.items || []);
        setPlans(planRes?.plans || []);
        loadPlans();
      })
      .catch((err) => toast.error(err.message || 'Failed to load website settings'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [school?.role]);

  if (!hasPermission('platform.websites.manage')) {
    return <Navigate to="/dashboard" replace />;
  }

  function setField(section, field, value) {
    setContent((prev) => ({
      ...prev,
      [section]: { ...prev[section], [field]: value },
    }));
  }

  function updateListItem(section, listKey, idx, patch) {
    setContent((prev) => {
      const list = [...(prev[section][listKey] || [])];
      list[idx] = typeof patch === 'object' && !Array.isArray(patch) ? { ...list[idx], ...patch } : patch;
      return { ...prev, [section]: { ...prev[section], [listKey]: list } };
    });
  }

  function addListItem(section, listKey, item) {
    setContent((prev) => ({
      ...prev,
      [section]: { ...prev[section], [listKey]: [...(prev[section][listKey] || []), item] },
    }));
  }

  function removeListItem(section, listKey, idx) {
    setContent((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        [listKey]: (prev[section][listKey] || []).filter((_, i) => i !== idx),
      },
    }));
  }

  function moveListItem(section, listKey, idx, dir) {
    setContent((prev) => {
      const list = [...(prev[section][listKey] || [])];
      const target = idx + dir;
      if (target < 0 || target >= list.length) return prev;
      const [row] = list.splice(idx, 1);
      list.splice(target, 0, row);
      return { ...prev, [section]: { ...prev[section], [listKey]: list } };
    });
  }

  async function handleSave() {
    setSaving(true);
    try {
      const res = await apiFetch('/website/admin/saas-site', {
        method: 'PUT',
        body: JSON.stringify(content),
      });
      setContent(mergeSaasSiteContent(res.content));
      setUpdatedAt(res.updated_at || '');
      if (res.theme) setPlatformTheme(res.theme);
      applyPlatformTheme(res.content?.brand?.theme);
      if (res.content?.brand?.name) setBrandName(res.content.brand.name);
      refreshBrandName();
      toast.success('Main SaaS website updated live! All dashboards now use this theme color.');
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (!window.confirm('Reset all main SaaS website sections back to default content?')) return;
    setSaving(true);
    try {
      const res = await apiFetch('/website/admin/saas-site/reset', { method: 'POST' });
      setContent(mergeSaasSiteContent(res.content));
      setUpdatedAt(res.updated_at || '');
      if (res.theme) setPlatformTheme(res.theme);
      applyPlatformTheme(res.content?.brand?.theme);
      if (res.content?.brand?.name) setBrandName(res.content.brand.name);
      refreshBrandName();
      toast.success('Website content reset to defaults');
    } catch (err) {
      toast.error(err.message || 'Reset failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleLeadStatus(id, status) {
    try {
      await apiFetch(`/website/admin/demo-requests/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      setLeads((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      toast.success('Enquiry status updated');
    } catch (err) {
      toast.error(err.message || 'Update failed');
    }
  }

  async function handleLeadDelete(id) {
    try {
      await apiFetch(`/website/admin/demo-requests/${id}`, { method: 'DELETE' });
      setLeads((prev) => prev.filter((r) => r.id !== id));
      toast.success('Enquiry removed');
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-orange-100 rounded-2xl p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-[#1D2B4F]">Platform Website</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Home · Features · Websites · Clients · Reviews · FAQ · Contact
            {updatedAt && ` · Saved ${new Date(updatedAt).toLocaleTimeString()}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/site"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#F59E0B] text-xs font-semibold text-[#D97706] hover:bg-[#FFF9F0] transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Live Site
          </a>
          <button
            type="button"
            onClick={handleReset}
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-orange-200 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-50 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] hover:opacity-95 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2 bg-white border border-orange-100 rounded-2xl p-2 shadow-sm">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition ${
              activeTab === id
                ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                : 'text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
            {id === 'contact' && leads.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-white text-[#EE6330] text-[10px] font-bold">
                {leads.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Same theme record that powers Website Themes — one source of truth. */}
      {platformTheme && (
        <div className="flex flex-wrap items-center gap-4 bg-white border border-orange-100 rounded-2xl p-4 shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
              style={{ background: platformTheme.swatch || '#1D2B4F' }}
            >
              <Layers className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1D2B4F] truncate">
                {platformTheme.label}
                <span className="ml-2 px-1.5 py-0.5 rounded-full bg-orange-50 text-[#EE6330] text-[9px] font-bold uppercase tracking-wide">
                  Website Theme
                </span>
                <span
                  className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wide ${
                    platformTheme.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {platformTheme.is_active ? 'Live' : 'Off'}
                </span>
              </p>
              <p className="text-[11px] text-gray-500 truncate">
                {(platformTheme.design?.sections || []).length} schema sections ·{' '}
                {platformTheme.schema_score || 0}% visual text schema · edits here and in
                Themes &amp; Templates stay in sync
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <span className="w-4 h-4 rounded-full border border-white shadow" style={{ background: platformTheme.swatch }} title="Primary colour" />
            <span className="w-4 h-4 rounded-full border border-white shadow" style={{ background: platformTheme.accent }} title="Accent colour" />
            <Link
              to="/admin/themes"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-orange-200 text-[11px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] transition"
            >
              Themes &amp; Templates
            </Link>
            <a
              href={`/theme-preview/${encodeURIComponent(platformTheme.key)}?edit=1`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1D2B4F] text-white text-[11px] font-semibold hover:opacity-90 transition"
            >
              Visual Editor
            </a>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <SkeletonPanel lines={4} />
          <SkeletonPanel lines={6} />
        </div>
      ) : (
        <div className="space-y-6">
          {/* HOME TAB */}
          {activeTab === 'home' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Brand &amp; Hero Content</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Brand Name"
                    value={content.brand.name}
                    onChange={(v) => setField('brand', 'name', v)}
                  />
                  <Input
                    label="Header Tagline"
                    value={content.brand.powered_by}
                    onChange={(v) => setField('brand', 'powered_by', v)}
                  />
                  <Input
                    label="Footer Powered By"
                    value={content.brand.footer_powered_by}
                    onChange={(v) => setField('brand', 'footer_powered_by', v)}
                  />
                </div>

                <div className="rounded-xl border border-orange-100 bg-[#FFFDF9] p-3.5">
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="block">
                      <span className="text-xs font-semibold text-[#1D2B4F]">Platform Theme Color</span>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="color"
                          value={/^#[0-9a-fA-F]{6}$/.test(content.brand.theme || '') ? content.brand.theme : '#EE6330'}
                          onChange={(e) => setField('brand', 'theme', e.target.value)}
                          className="w-11 h-9 rounded-lg border border-orange-200 bg-white cursor-pointer"
                        />
                        <input
                          type="text"
                          value={content.brand.theme || '#EE6330'}
                          onChange={(e) => setField('brand', 'theme', e.target.value)}
                          placeholder="#EE6330"
                          className="w-32 px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm font-mono text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                        />
                      </div>
                    </label>
                    <div className="flex flex-wrap gap-1.5 pb-1">
                      {['#EE6330', '#1E3A8A', '#0F5132', '#881337', '#312E81', '#0D2D52'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setField('brand', 'theme', hex)}
                          title={hex}
                          className={`w-7 h-7 rounded-full border-2 ${
                            (content.brand.theme || '').toLowerCase() === hex.toLowerCase()
                              ? 'border-[#1D2B4F]'
                              : 'border-white'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-[#7A6A5A] mt-2">
                    This single color is applied to the Super Admin dashboard and every client school dashboard
                    (including the Try Demo portal). Save &amp; Publish to update all of them.
                  </p>
                </div>
                <Input
                  label="Eyebrow (small badge above the headline)"
                  value={content.home.eyebrow || ''}
                  onChange={(v) => setField('home', 'eyebrow', v)}
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Headline Prefix"
                    value={content.home.headline_prefix}
                    onChange={(v) => setField('home', 'headline_prefix', v)}
                  />
                  <Input
                    label="Headline Highlight (Saffron)"
                    value={content.home.headline_highlight}
                    onChange={(v) => setField('home', 'headline_highlight', v)}
                  />
                  <Input
                    label="Headline Suffix"
                    value={content.home.headline_suffix}
                    onChange={(v) => setField('home', 'headline_suffix', v)}
                  />
                </div>
                <TextArea
                  label="Hero Subtitle"
                  value={content.home.subtitle}
                  onChange={(v) => setField('home', 'subtitle', v)}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Primary Button Text"
                    value={content.home.primary_cta}
                    onChange={(v) => setField('home', 'primary_cta', v)}
                  />
                  <Input
                    label="Secondary Button Text"
                    value={content.home.secondary_cta}
                    onChange={(v) => setField('home', 'secondary_cta', v)}
                  />
                </div>
              </div>

              {/* Hero Flow Pills */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Hero Pills (fallback)</h2>
                  <button
                    type="button"
                    onClick={() => addListItem('home', 'flow_pills', '✨ New Module')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Pill
                  </button>
                </div>
                <p className="text-[11px] text-gray-500 -mt-1">
                  Shown only until the live category catalog loads. The hero normally lists every
                  business category automatically.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(content.home.flow_pills || []).map((pill, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={pill}
                        onChange={(e) => updateListItem('home', 'flow_pills', i, e.target.value)}
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('home', 'flow_pills', i)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Hero metrics are computed live from the theme/client catalog
                  (/public/website-samples) — nothing to configure here. */}

              {/* Hero proof stats — the three numbers under the CTAs */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Hero Proof Stats</h2>
                  <button
                    type="button"
                    onClick={() => addListItem('home', 'trust_stats', { value: '0', label: 'New stat' })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Stat
                  </button>
                </div>
                <p className="text-[11px] text-gray-500 -mt-1">
                  Three numbers shown in a strip under the hero buttons.
                </p>
                <div className="space-y-2">
                  {(content.home.trust_stats || []).map((stat, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={stat.value || ''}
                        onChange={(e) => updateListItem('home', 'trust_stats', i, { value: e.target.value })}
                        placeholder="40+"
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-center"
                      />
                      <input
                        type="text"
                        value={stat.label || ''}
                        onChange={(e) => updateListItem('home', 'trust_stats', i, { label: e.target.value })}
                        placeholder="Label"
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('home', 'trust_stats', i)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* One-click console copy — the interactive hero demo */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">One-Click Console Copy</h2>
                <p className="text-[11px] text-gray-500 -mt-1">
                  Wording inside the live build demo in the hero.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    ['category_label', 'Category picker label'],
                    ['build_label', 'Build button'],
                    ['briefing_label', 'Brief phase label'],
                    ['drafting_label', 'Drafting phase label'],
                    ['ready_label', 'Ready label'],
                    ['live_badge', 'Live badge'],
                    ['pages_label', 'Pages counter label'],
                    ['replay_label', 'Replay button'],
                  ].map(([key, label]) => (
                    <div key={key}>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">{label}</label>
                      <input
                        type="text"
                        value={content.home.one_click?.[key] || ''}
                        onChange={(e) =>
                          setField('home', 'one_click', {
                            ...(content.home.one_click || {}),
                            [key]: e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Campus Trust Strip */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Trust Strip</h2>
                  <button
                    type="button"
                    onClick={() => addListItem('home', 'trust_strip', { badge: 'NEW', name: 'Client Name' })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Item
                  </button>
                </div>
                <div className="space-y-2.5">
                  {(content.home.trust_strip || []).map((item, i) => (
                    <div key={i} className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <input
                        type="text"
                        value={item.badge}
                        onChange={(e) => updateListItem('home', 'trust_strip', i, { badge: e.target.value })}
                        placeholder="Category"
                        className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold"
                      />
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) => updateListItem('home', 'trust_strip', i, { name: e.target.value })}
                        placeholder="Client name"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('home', 'trust_strip', i)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* FEATURES TAB */}
          {activeTab === 'features' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Features Section Header</h2>
                <Input
                  label="Eyebrow (small label above the heading)"
                  value={content.features.eyebrow || ''}
                  onChange={(v) => setField('features', 'eyebrow', v)}
                />
                <Input
                  label="Section Heading"
                  value={content.features.heading}
                  onChange={(v) => setField('features', 'heading', v)}
                />
                <TextArea
                  label="Section Subtitle"
                  value={content.features.subtitle}
                  onChange={(v) => setField('features', 'subtitle', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Workflow Steps (Arrow Cards)</h2>
                  <button
                    type="button"
                    onClick={() =>
                      addListItem('features', 'steps', {
                        emoji: '⚡',
                        badge: 'STEP',
                        title: 'New Step',
                        desc: 'Short description',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Step
                  </button>
                </div>
                <div className="space-y-3">
                  {(content.features.steps || []).map((step, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <input
                        type="text"
                        value={step.emoji}
                        onChange={(e) => updateListItem('features', 'steps', i, { emoji: e.target.value })}
                        placeholder="Emoji"
                        className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-center"
                      />
                      <input
                        type="text"
                        value={step.badge}
                        onChange={(e) => updateListItem('features', 'steps', i, { badge: e.target.value })}
                        placeholder="Badge"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={step.title}
                        onChange={(e) => updateListItem('features', 'steps', i, { title: e.target.value })}
                        placeholder="Title"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={step.desc}
                        onChange={(e) => updateListItem('features', 'steps', i, { desc: e.target.value })}
                        placeholder="Description"
                        className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('features', 'steps', i)}
                        className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="text"
                        value={step.detail || ''}
                        onChange={(e) => updateListItem('features', 'steps', i, { detail: e.target.value })}
                        placeholder="Panel detail — one sentence shown when this step is selected"
                        className="sm:col-span-12 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <input
                        type="text"
                        value={(step.points || []).join(', ')}
                        onChange={(e) =>
                          updateListItem('features', 'steps', i, {
                            points: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="Bullet points, comma separated"
                        className="sm:col-span-12 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-600"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Guarantees Strip</h2>
                  <button
                    type="button"
                    onClick={() =>
                      addListItem('features', 'guarantees', {
                        title: 'New guarantee',
                        desc: 'One short supporting line.',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Guarantee
                  </button>
                </div>
                <p className="text-[11px] text-gray-500 -mt-1">
                  Four short promises shown under the platform steps.
                </p>
                <div className="space-y-2">
                  {(content.features.guarantees || []).map((item, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={item.title || ''}
                        onChange={(e) => updateListItem('features', 'guarantees', i, { title: e.target.value })}
                        placeholder="Title"
                        className="w-1/3 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={item.desc || ''}
                        onChange={(e) => updateListItem('features', 'guarantees', i, { desc: e.target.value })}
                        placeholder="Description"
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('features', 'guarantees', i)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

            </>
          )}

          {/* WEBSITES TAB */}
          {activeTab === 'websites' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Design Portfolio Section Header</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.websites.eyebrow}
                    onChange={(v) => setField('websites', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.websites.heading}
                    onChange={(v) => setField('websites', 'heading', v)}
                  />
                  <Input
                    label="CTA Button Label"
                    value={content.websites.cta_label}
                    onChange={(v) => setField('websites', 'cta_label', v)}
                  />
                </div>
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <div>
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Display Rules · Per Category</h2>
                  <p className="text-[11px] text-gray-500">
                    Each card is a live site preview, so the first row is shown and the rest sits
                    behind “View all N designs”. Recommended: 4 per category, curated order.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Designs per category (0 = show all)"
                    value={String(content.portfolio?.per_category ?? 4)}
                    onChange={(v) => setField('portfolio', 'per_category', Number(v.replace(/[^\d]/g, '')) || 0)}
                  />
                  <Input
                    label="Show all when a category has ≤ N designs"
                    value={String(content.portfolio?.auto_all_max ?? 6)}
                    onChange={(v) => setField('portfolio', 'auto_all_max', Number(v.replace(/[^\d]/g, '')) || 0)}
                  />
                  <Input
                    label="Max client websites per category (performance cap)"
                    value={String(content.portfolio?.client_cap ?? 12)}
                    onChange={(v) => setField('portfolio', 'client_cap', Number(v.replace(/[^\d]/g, '')) || 0)}
                  />
                  <label className="block">
                    <span className="text-xs font-semibold text-[#1D2B4F]">Display order</span>
                    <select
                      value={content.portfolio?.order || 'curated'}
                      onChange={(e) => setField('portfolio', 'order', e.target.value)}
                      className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                    >
                      <option value="curated">Curated — stable, same order every visit</option>
                      <option value="random">Random — rotate on every visit</option>
                    </select>
                  </label>
                </div>
                <p className="text-[11px] text-gray-500">
                  Live client websites take the first slots, then theme designs fill the rest.
                  Small categories (<i>≤ N</i>) skip the button and show everything at once.
                  The client cap keeps the live iframe count bounded at any tenant count.
                </p>
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-[#1D2B4F]">Design Portfolio · All Categories</h2>
                    <p className="text-[11px] text-gray-500">
                      Auto-synced — every business category with its live designs and client websites.
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    LIVE · {portfolioCategories.length} CATEGORIES
                  </span>
                </div>

                {portfolioCategories.length > 0 ? (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {portfolioCategories.map((cat) => {
                        const on = activePortfolioCat?.key === cat.key;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            onClick={() => setPortfolioCat(cat.key)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[11px] font-bold border transition ${
                              on
                                ? 'bg-[#1D2B4F] text-white border-[#1D2B4F]'
                                : 'bg-white text-gray-600 border-gray-200 hover:border-[#EE6330] hover:text-[#EE6330]'
                            }`}
                          >
                            {cat.label}
                            <span className={`text-[10px] ${on ? 'text-white/70' : 'text-gray-400'}`}>
                              {cat.total ?? ((cat.themes?.length || 0) + (cat.clients?.length || 0))}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {activePortfolioCat?.blurb && (
                      <p className="text-[11px] text-gray-500">{activePortfolioCat.blurb}</p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {activeCategoryClients.map((client) => {
                        const href = `${siteHref(client.category || activePortfolioCat?.key, client.slug)}${
                          client.preview_theme ? `?preview_theme=${encodeURIComponent(client.preview_theme)}` : ''
                        }`;
                        return (
                          <div key={`client-${client.slug}`} className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex flex-col">
                            <div className="relative bg-slate-200 overflow-hidden border-b border-slate-200">
                              <ThemeLivePreview src={href} title={client.name} height={900} />
                            </div>
                            <div className="p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#1D2B4F] truncate">{client.name}</div>
                                <div className="text-[10px] text-gray-500 truncate">
                                  {categoryLabelFor(catalogItems, client.category) || activePortfolioCat?.label || 'Client'}
                                  {client.city ? ` · ${client.city}` : ''}
                                </div>
                              </div>
                              <a
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-orange-200 text-[10px] font-bold text-[#EE6330] hover:bg-[#EE6330] hover:text-white transition"
                              >
                                Open <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                        );
                      })}

                      {activeCategoryThemes.map((theme) => {
                        const href = `/theme-preview/${theme.id}`;
                        return (
                          <div key={`theme-${theme.id}`} className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex flex-col">
                            <div className="relative bg-slate-200 overflow-hidden border-b border-slate-200">
                              <ThemeLivePreview src={href} title={theme.label} height={900} />
                            </div>
                            <div className="p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full ring-1 ring-white shadow shrink-0"
                                    style={{ backgroundColor: theme.swatch }}
                                  />
                                  <span className="text-xs font-bold text-[#1D2B4F] truncate">{theme.label}</span>
                                </div>
                                <div className="text-[10px] text-gray-500 truncate">{theme.tag || activePortfolioCat?.short}</div>
                              </div>
                              <a
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-orange-200 text-[10px] font-bold text-[#EE6330] hover:bg-[#EE6330] hover:text-white transition"
                              >
                                Preview <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {activeCategoryThemes.length === 0 && activeCategoryClients.length === 0 && (
                      <div className="rounded-xl border border-dashed border-orange-200 bg-[#FFFDF9] p-8 text-center text-xs font-semibold text-gray-500">
                        This category is being designed — new themes appear here automatically.
                      </div>
                    )}
                  </>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {(liveSamples.samples || []).map((tpl, i) => (
                      <div
                        key={tpl.id || i}
                        className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden"
                      >
                        <div className="relative bg-slate-200 overflow-hidden border-b border-slate-200">
                          <ThemeLivePreview
                            src={`/theme-preview/${tpl.id}`}
                            title={`${tpl.label || 'Theme'} live preview`}
                            height={900}
                          />
                        </div>
                        <div className="p-2.5 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full ring-1 ring-white shadow"
                              style={{ backgroundColor: tpl.swatch }}
                            />
                            <span className="text-xs font-bold text-[#1D2B4F]">
                              {tpl.label || `Sample ${i + 1}`}
                            </span>
                          </div>
                          <div className="text-[10px] text-gray-500">{tpl.tag}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#1D2B4F]">Home Trust Strip · Featured Clients</h2>
                    <p className="text-[11px] text-gray-500">
                      The 4 client cards just below the hero. Pick a slot per client —
                      unstarred clients are skipped, and QA/test tenants never appear.
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    {featuredCount} FEATURED
                  </span>
                </div>

                {/* Search + category filter: usable with 5 clients or 500. */}
                <div className="grid grid-cols-1 sm:grid-cols-[1fr,180px] gap-2">
                  <input
                    type="search"
                    value={featuredQuery}
                    onChange={(e) => {
                      setFeaturedQuery(e.target.value);
                      setFeaturedPage(0);
                    }}
                    placeholder={`Search ${allClientRows.length} clients by name or city…`}
                    className="w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                  />
                  <select
                    value={featuredCat}
                    onChange={(e) => {
                      setFeaturedCat(e.target.value);
                      setFeaturedPage(0);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                  >
                    <option value="">All categories</option>
                    {catalogItems.map(({ key, label }) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                </div>

                {pickerRows.length ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {pickerSlice.map((client) => (
                      <div
                        key={`featured-${client.slug}`}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                          Number(client.featured_rank) > 0
                            ? 'border-[#F59E0B]/60 bg-[#FFF9F0]'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#1D2B4F] truncate">{client.name}</div>
                          <div className="text-[10px] text-gray-500 truncate">
                            {categoryLabelFor(catalogItems, client.category) || client.category || 'Client'}
                            {client.city && client.city !== 'India' ? ` · ${client.city}` : ' · city missing'}
                          </div>
                        </div>
                        <select
                          value={String(client.featured_rank || 0)}
                          onChange={(e) => setFeaturedRank(client, Number(e.target.value))}
                          className="shrink-0 text-[11px] font-bold px-2 py-1 rounded-lg border border-orange-200 bg-white text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                        >
                          <option value="0">Off</option>
                          <option value="1">Slot 1</option>
                          <option value="2">Slot 2</option>
                          <option value="3">Slot 3</option>
                          <option value="4">Slot 4</option>
                        </select>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-500">
                    {allClientRows.length ? 'No client matches that search.' : 'No client with a live site yet.'}
                  </p>
                )}

                {pickerPages > 1 && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <p className="text-[11px] text-gray-500">
                      {pickerPageSafe * FEATURED_PAGE_SIZE + 1}–
                      {Math.min((pickerPageSafe + 1) * FEATURED_PAGE_SIZE, pickerRows.length)} of {pickerRows.length}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={pickerPageSafe === 0}
                        onClick={() => setFeaturedPage(pickerPageSafe - 1)}
                        className="px-2.5 py-1 rounded-lg border border-orange-200 bg-white text-[11px] font-bold text-[#1D2B4F] disabled:opacity-40"
                      >
                        Prev
                      </button>
                      <span className="text-[11px] font-bold text-[#1D2B4F]">
                        {pickerPageSafe + 1} / {pickerPages}
                      </span>
                      <button
                        type="button"
                        disabled={pickerPageSafe >= pickerPages - 1}
                        onClick={() => setFeaturedPage(pickerPageSafe + 1)}
                        className="px-2.5 py-1 rounded-lg border border-orange-200 bg-white text-[11px] font-bold text-[#1D2B4F] disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* PRICING TAB */}
          {activeTab === 'pricing' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <div>
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Pricing Section Copy</h2>
                  <p className="text-[11px] text-gray-500">
                    Section copy only. The pricing cards themselves are managed below.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.pricing?.eyebrow || ''}
                    onChange={(v) => setField('pricing', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.pricing?.heading || ''}
                    onChange={(v) => setField('pricing', 'heading', v)}
                  />
                </div>
                <TextArea
                  label="Subtitle"
                  value={content.pricing?.subtitle || ''}
                  onChange={(v) => setField('pricing', 'subtitle', v)}
                  rows={2}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Plan Button Label"
                    value={content.pricing?.cta_label || ''}
                    onChange={(v) => setField('pricing', 'cta_label', v)}
                  />
                  <Input
                    label="Custom Plan Button Label"
                    value={content.pricing?.cta_custom_label || ''}
                    onChange={(v) => setField('pricing', 'cta_custom_label', v)}
                  />
                </div>
                <Input
                  label="Footnote"
                  value={content.pricing?.note || ''}
                  onChange={(v) => setField('pricing', 'note', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#1D2B4F]">Plan Cards on /site</h2>
                    <p className="text-[11px] text-gray-500">
                      Create, edit or delete the pricing cards. Changes go live on the landing page immediately.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {planRows !== null && <AddPlanForm onCreated={loadPlans} />}
                    <Link
                      to="/admin/billing"
                      className="text-[11px] font-bold text-[#EE6330] hover:underline"
                    >
                      Limits & entitlements →
                    </Link>
                  </div>
                </div>

                {planRows === null ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {plans.map((plan) => (
                      <div key={plan.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="text-xs font-bold text-[#1D2B4F]">{plan.name}</div>
                        <div className="text-[11px] text-gray-500">
                          {plan.custom_price ? 'Custom pricing' : `₹${Number(plan.price || 0).toLocaleString('en-IN')} / ${plan.billing_cycle_label || 'month'}`}
                        </div>
                        <div className="mt-1 text-[10px] font-semibold text-gray-400">
                          Read-only — needs billing access
                        </div>
                      </div>
                    ))}
                    {plans.length === 0 && (
                      <p className="text-[11px] text-gray-500">No plans in the billing catalog yet.</p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {planRows.map((plan) => (
                      <PlanEditorRow key={plan.id} plan={plan} onChanged={loadPlans} />
                    ))}
                    {planRows.length === 0 && (
                      <p className="text-[11px] text-gray-500">
                        No plans yet — add the first pricing card above.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* LIVE DEMO TAB */}
          {activeTab === 'live_demo' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Related Clients Section Header</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.live_demo.eyebrow}
                    onChange={(v) => setField('live_demo', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.live_demo.heading}
                    onChange={(v) => setField('live_demo', 'heading', v)}
                  />
                  <Input
                    label="Login Link Text"
                    value={content.live_demo.login_link_label}
                    onChange={(v) => setField('live_demo', 'login_link_label', v)}
                  />
                </div>
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-[#1D2B4F]">Related Clients · All Categories</h2>
                    <p className="text-[11px] text-gray-500">
                      Auto-generated from Super Admin–approved clients — no fixed names, same API as the landing page.
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    LIVE · {relatedClients.length}
                  </span>
                </div>
                {relatedClients.length === 0 ? (
                  <div className="p-6 text-center text-xs text-gray-500">
                    No approved client yet — this list fills automatically.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {relatedClients.map((client, i) => {
                      const href = `${siteHref(client.category, client.slug)}${
                        client.preview_theme ? `?preview_theme=${encodeURIComponent(client.preview_theme)}` : ''
                      }`;
                      return (
                        <div
                          key={`${client.id || client.slug}-${i}`}
                          className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                        >
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[#EE6330]">
                            {categoryLabelFor(catalogItems, client.category) || 'Client'}
                            {client.city && client.city !== 'India' ? ` · ${client.city}` : ''}
                          </span>
                          <span className="text-xs font-semibold text-[#1D2B4F] flex-1 min-w-[140px]">
                            {client.name}
                          </span>
                          <span
                            className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                              client.is_published
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-gray-200 text-gray-600'
                            }`}
                          >
                            {client.is_published ? 'SITE LIVE' : 'SITE SOON'}
                          </span>
                          <a
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-orange-200 text-[10px] font-bold text-[#EE6330] hover:bg-[#EE6330] hover:text-white transition"
                          >
                            Open <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* REVIEWS / TESTIMONIALS TAB */}
          {activeTab === 'reviews' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Client Reviews Header</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.testimonials.eyebrow}
                    onChange={(v) => setField('testimonials', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.testimonials.heading}
                    onChange={(v) => setField('testimonials', 'heading', v)}
                  />
                </div>
                <TextArea
                  label="Subtitle"
                  value={content.testimonials.subtitle}
                  onChange={(v) => setField('testimonials', 'subtitle', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">
                    Reviews ({content.testimonials.items?.length || 0})
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      addListItem('testimonials', 'items', {
                        name: 'School Leader',
                        role: 'Principal',
                        meta: 'CBSE School · City',
                        rating: 5,
                        quote: 'Write the client review here…',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Review
                  </button>
                </div>
                <div className="space-y-3">
                  {(content.testimonials.items || []).map((rev, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <input
                        type="text"
                        value={rev.name}
                        onChange={(e) => updateListItem('testimonials', 'items', i, { name: e.target.value })}
                        placeholder="Reviewer Name"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <input
                        type="text"
                        value={rev.role}
                        onChange={(e) => updateListItem('testimonials', 'items', i, { role: e.target.value })}
                        placeholder="Designation"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <input
                        type="text"
                        value={rev.meta}
                        onChange={(e) => updateListItem('testimonials', 'items', i, { meta: e.target.value })}
                        placeholder="Board · City"
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <select
                        value={rev.rating || 5}
                        onChange={(e) =>
                          updateListItem('testimonials', 'items', i, { rating: Number(e.target.value) })
                        }
                        className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            {n}★
                          </option>
                        ))}
                      </select>
                      <textarea
                        rows={2}
                        value={rev.quote}
                        onChange={(e) => updateListItem('testimonials', 'items', i, { quote: e.target.value })}
                        placeholder="Review text"
                        className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('testimonials', 'items', i)}
                        className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* FAQ TAB */}
          {activeTab === 'faqs' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">FAQ Section Header</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Eyebrow Label"
                    value={content.faqs.eyebrow}
                    onChange={(v) => setField('faqs', 'eyebrow', v)}
                  />
                  <Input
                    label="Section Heading"
                    value={content.faqs.heading}
                    onChange={(v) => setField('faqs', 'heading', v)}
                  />
                </div>
                <TextArea
                  label="Subtitle"
                  value={content.faqs.subtitle}
                  onChange={(v) => setField('faqs', 'subtitle', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-[#1D2B4F]">
                      Questions ({content.faqs.items?.length || 0})
                    </h2>
                    <p className="text-[11px] text-gray-500">
                      Shown on the main SaaS website FAQ section, in this order.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      addListItem('faqs', 'items', {
                        question: 'New question?',
                        answer: 'Write the answer here…',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add FAQ
                  </button>
                </div>
                <div className="space-y-3">
                  {(content.faqs.items || []).map((faq, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200"
                    >
                      <input
                        type="text"
                        value={faq.question}
                        onChange={(e) => updateListItem('faqs', 'items', i, { question: e.target.value })}
                        placeholder="Question"
                        className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#1D2B4F]"
                      />
                      <textarea
                        rows={2}
                        value={faq.answer}
                        onChange={(e) => updateListItem('faqs', 'items', i, { answer: e.target.value })}
                        placeholder="Answer"
                        className="sm:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <div className="sm:col-span-2 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={i === 0}
                          onClick={() => moveListItem('faqs', 'items', i, -1)}
                          className="p-1.5 text-slate-500 hover:bg-slate-200 rounded-lg disabled:opacity-30"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={i === (content.faqs.items?.length || 0) - 1}
                          onClick={() => moveListItem('faqs', 'items', i, 1)}
                          className="p-1.5 text-slate-500 hover:bg-slate-200 rounded-lg disabled:opacity-30"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => removeListItem('faqs', 'items', i)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* CONTACT & DEMO LEADS TAB */}
          {activeTab === 'contact' && (
            <>
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-4 shadow-sm">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Contact, Footer &amp; Demo Modal Details</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Phone Number"
                    value={content.contact.phone}
                    onChange={(v) => setField('contact', 'phone', v)}
                  />
                  <Input
                    label="Office Address"
                    value={content.contact.address}
                    onChange={(v) => setField('contact', 'address', v)}
                  />
                  <Input
                    label="Contact Section Eyebrow"
                    value={content.contact.eyebrow}
                    onChange={(v) => setField('contact', 'eyebrow', v)}
                  />
                  <Input
                    label="Contact Section Heading"
                    value={content.contact.heading}
                    onChange={(v) => setField('contact', 'heading', v)}
                  />
                  <Input
                    label="Inline Form Title"
                    value={content.contact.form_title}
                    onChange={(v) => setField('contact', 'form_title', v)}
                  />
                  <Input
                    label="Footer Copyright Text"
                    value={content.contact.copyright_text}
                    onChange={(v) => setField('contact', 'copyright_text', v)}
                  />
                  <Input
                    label="Demo Modal Heading"
                    value={content.contact.modal_heading}
                    onChange={(v) => setField('contact', 'modal_heading', v)}
                  />
                  <Input
                    label="Demo Modal Highlight"
                    value={content.contact.modal_highlight}
                    onChange={(v) => setField('contact', 'modal_highlight', v)}
                  />
                  <Input
                    label="Demo Modal Side Title"
                    value={content.contact.modal_side_title}
                    onChange={(v) => setField('contact', 'modal_side_title', v)}
                  />
                </div>
                <TextArea
                  label="Demo Modal Side Description"
                  value={content.contact.modal_side_desc}
                  onChange={(v) => setField('contact', 'modal_side_desc', v)}
                />
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F]">Contact Emails (Displayed in Contact &amp; Footer)</h2>
                  <button
                    type="button"
                    onClick={() => addListItem('contact', 'emails', 'hello@selectionaim.com')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Email
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(content.contact.emails || []).map((email, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => updateListItem('contact', 'emails', i, e.target.value)}
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeListItem('contact', 'emails', i)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Received Demo Requests */}
              <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                    <Inbox className="w-4 h-4 text-brand-600" />
                    Website Demo Enquiries ({leads.length})
                  </h2>
                </div>
                {leads.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No demo enquiries submitted yet from the main website.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2">Name</th>
                          <th className="px-3 py-2">Business</th>
                          <th className="px-3 py-2">Contact</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {leads.map((lead) => (
                          <tr key={lead.id}>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">
                              {lead.name}
                              {lead.plan_code && (
                                <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                                  {lead.plan_code}
                                </span>
                              )}
                              {lead.source === 'upgrade_request' && (
                                <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                                  upgrade
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-slate-700">
                              <div className="font-semibold">{lead.school_name || '—'}</div>
                              {lead.category && (
                                <div className="text-[11px] text-slate-400">
                                  {categoryLabelFor(catalogItems, lead.category) || lead.category}
                                  {lead.country ? ` · ${lead.country}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              <div>{lead.phone}</div>
                              {lead.email && <div className="text-[11px] text-slate-400">{lead.email}</div>}
                            </td>
                            <td className="px-3 py-2.5">
                              <select
                                value={lead.status}
                                onChange={(e) => handleLeadStatus(lead.id, e.target.value)}
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                              >
                                {LEAD_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st.replace('_', ' ')}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleLeadDelete(lead.id)}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'sections' && (
            <AdminSaasSectionsPanel content={content} setContent={setContent} />
          )}
        </div>
      )}
    </div>
  );
}
