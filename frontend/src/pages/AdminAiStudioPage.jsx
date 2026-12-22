import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  Save,
  Sparkles,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCatalog, categoryLabelFor } from '../lib/catalog';
import { SkeletonList } from '../components/ui/Loading';

const DEFAULT_FORM = {
  provider: 'openai',
  api_key: '',
  model: 'gpt-4o-mini',
  base_url: 'https://api.openai.com/v1',
  is_active: true,
};

const BRIEF_FIELDS = [
  { key: 'school_name', label: 'Business / institution name', placeholder: 'e.g. Sunrise Public School' },
  { key: 'board', label: 'Board / industry', placeholder: 'CBSE / ICSE / IB · Tax / Gym / Clinic' },
  { key: 'city', label: 'City', placeholder: 'New Delhi' },
  { key: 'address', label: 'Address', placeholder: 'Sector 12, New Delhi' },
  { key: 'classes', label: 'Classes / services offered', placeholder: 'Nursery to Class XII · ITR, GST, Audit' },
  { key: 'subjects', label: 'Specialities / streams', placeholder: 'Science, Commerce · Individual, Corporate' },
  { key: 'facilities', label: 'Facilities / highlights', placeholder: 'Labs, Library, Sports · 24h reports' },
  { key: 'logo_url', label: 'Logo URL (optional)', placeholder: '/uploads/school_logos/...' },
];

const TABS = [
  { id: 'provider', label: 'AI Provider', hint: 'API key, model & connection test', icon: KeyRound },
  { id: 'builds', label: 'Client Builds', hint: 'Generate, preview, lock or reset any client', icon: Building2 },
  { id: 'controls', label: 'Limits & Safety', hint: 'Daily quota, client access & platform lock', icon: Zap },
];

export default function AdminAiStudioPage() {
  const { school, hasPermission } = useAuth();
  const { items: catalogItems } = useCatalog();
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [items, setItems] = useState([]);
  const [loadingSchools, setLoadingSchools] = useState(true);
  const [target, setTarget] = useState(null);
  const [brief, setBrief] = useState({});
  const [generating, setGenerating] = useState(false);
  const [builder, setBuilder] = useState(null);
  const [builderLimit, setBuilderLimit] = useState(3);
  const [builderOn, setBuilderOn] = useState(true);
  const [builderBusy, setBuilderBusy] = useState('');
  const [savingBuilder, setSavingBuilder] = useState(false);
  const [platformLockOn, setPlatformLockOn] = useState(false);
  const [planQuotas, setPlanQuotas] = useState([]);
  const [loadingQuotas, setLoadingQuotas] = useState(true);
  const [savingQuotas, setSavingQuotas] = useState(false);
  const [tab, setTab] = useState('provider');
  const [refreshing, setRefreshing] = useState(false);

  async function loadBuilder() {
    try {
      const res = await apiFetch('/website/admin/ai-builder');
      setBuilder(res);
      setBuilderLimit(res.daily_limit || 3);
      setBuilderOn(Boolean(res.builder_enabled));
      setPlatformLockOn(Boolean(res.platform_locked));
    } catch (err) {
      toast.error(err.message || 'Could not load AI builder control');
    }
  }

  async function loadPlanQuotas() {
    setLoadingQuotas(true);
    try {
      const res = await apiFetch('/website/admin/ai-builder/plan-quotas');
      setPlanQuotas(Array.isArray(res.plans) ? res.plans : []);
    } catch (err) {
      setPlanQuotas([]);
      toast.error(err.message || 'Could not load plan AI quotas');
    } finally {
      setLoadingQuotas(false);
    }
  }

  async function savePlanQuotas() {
    setSavingQuotas(true);
    try {
      await apiFetch('/website/admin/ai-builder/plan-quotas', {
        method: 'PUT',
        body: JSON.stringify({
          plans: planQuotas.map((p) => ({
            code: p.code,
            ai_generations_per_month: Math.max(0, Number(p.ai_generations_per_month) || 0),
          })),
        }),
      });
      toast.success('Plan AI quotas saved — pricing bullets updated');
      loadPlanQuotas();
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSavingQuotas(false);
    }
  }

  async function saveBuilderSettings() {
    setSavingBuilder(true);
    try {
      await apiFetch('/website/admin/ai-builder/settings', {
        method: 'PUT',
        body: JSON.stringify({
          daily_limit: Number(builderLimit) || 3,
          builder_enabled: Boolean(builderOn),
          platform_locked: Boolean(platformLockOn),
        }),
      });
      toast.success('AI builder limits saved');
      loadBuilder();
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSavingBuilder(false);
    }
  }

  async function builderAction(schoolId, action) {
    setBuilderBusy(`${schoolId}:${action}`);
    try {
      const res = await apiFetch(`/website/admin/ai-builder/${schoolId}/${action}`, { method: 'POST' });
      toast.success(res.message || 'Updated');
      loadBuilder();
    } catch (err) {
      toast.error(err.message || 'Action failed');
    } finally {
      setBuilderBusy('');
    }
  }

  async function loadSettings() {
    try {
      const data = await apiFetch('/website/admin/ai-settings');
      setSettings(data);
      setForm((prev) => ({
        ...prev,
        provider: data.provider || 'openai',
        model: data.model || prev.model,
        base_url: data.base_url || prev.base_url,
        is_active: Boolean(data.is_active),
        api_key: '',
      }));
    } catch (err) {
      toast.error(err.message || 'Could not load AI settings');
    }
  }

  async function loadSchools() {
    setLoadingSchools(true);
    try {
      const data = await apiFetch('/website/admin/all');
      setItems(data.items || []);
    } catch (err) {
      toast.error(err.message || 'Could not load clients');
    } finally {
      setLoadingSchools(false);
    }
  }

  useEffect(() => {
    loadSettings();
    loadSchools();
    loadBuilder();
    loadPlanQuotas();
  }, []);

  async function refreshAll() {
    setRefreshing(true);
    await Promise.all([loadSettings(), loadSchools(), loadBuilder(), loadPlanQuotas()]);
    setRefreshing(false);
  }

  const providers = settings?.providers || [];
  const activeProvider = useMemo(
    () => providers.find((p) => p.id === form.provider),
    [providers, form.provider]
  );

  // One source of truth for "can anything generate right now": the provider must
  // be configured and active *and* the client builder must not be paused.
  const configured = Boolean(settings?.configured);
  const providerOn = Boolean(settings?.is_active);
  const builderOnServer = builder ? Boolean(builder.builder_enabled) : Boolean(settings?.builder_enabled);
  const platformLocked = Boolean(builder?.platform_locked);
  const aiLive = configured && providerOn && builderOnServer && !platformLocked;
  const aiPaused = configured && providerOn && !builderOnServer;

  // One row per client: website record + builder quota/lock state, so the page
  // never lists the same client twice in two separate tables.
  const clients = useMemo(() => {
    const rows = new Map((builder?.schools || []).map((r) => [r.school_id, r]));
    return items.map((item) => ({ item, row: rows.get(item.school.id) || null }));
  }, [items, builder]);

  const counts = useMemo(
    () => ({
      total: clients.length,
      live: clients.filter(({ item }) => item.website?.is_published).length,
      pending: clients.filter(({ item }) => !item.website?.is_published).length,
      locked: clients.filter(({ row }) => row?.is_locked).length,
    }),
    [clients]
  );

  function chooseProvider(pid) {
    const p = providers.find((x) => x.id === pid);
    setForm((prev) => ({
      ...prev,
      provider: pid,
      model: p?.default_model || prev.model,
      base_url: p?.default_base_url || prev.base_url,
    }));
  }

  async function handleSave() {
    setSaving(true);
    try {
      const payload = { ...form };
      if (!payload.api_key) delete payload.api_key;
      const data = await apiFetch('/website/admin/ai-settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setSettings(data);
      setForm((prev) => ({ ...prev, api_key: '' }));
      toast.success('AI API settings saved');
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const payload = {
        provider: form.provider,
        model: form.model,
        base_url: form.base_url,
      };
      if (form.api_key) payload.api_key = form.api_key;
      const res = await apiFetch('/website/admin/ai-settings/test', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setTestResult({ ok: true, ...res });
      toast.success(`AI connected · ${res.model} · ${res.latency_ms} ms`);
    } catch (err) {
      setTestResult({ ok: false, error: err.message || 'AI connection failed' });
      toast.error(err.message || 'AI connection failed');
    } finally {
      setTesting(false);
    }
  }

  function openGenerate(item) {
    setTarget(item);
    setBrief({
      school_name: item.school.school_name,
      board: item.school.board || '',
      city: item.school.city || '',
      address: item.website.address || '',
      classes: item.website.classes_offered || '',
      subjects: '',
      facilities: '',
      logo_url: item.website.logo_url || '',
      theme: item.website.theme_color || '',
    });
  }

  async function handleGenerate() {
    if (!target) return;
    setGenerating(true);
    try {
      const res = await apiFetch(`/website/admin/${target.school.id}/ai-generate`, {
        method: 'POST',
        body: JSON.stringify(brief),
      });
      toast.success(res.message || 'Website generated with AI');
      setTarget(null);
      await Promise.all([loadSchools(), loadBuilder()]);
    } catch (err) {
      toast.error(err.message || 'Generation failed');
    } finally {
      setGenerating(false);
    }
  }

  if (!hasPermission('platform.ai_studio.manage')) {
    return <div className="p-6 text-sm text-gray-500">Super Admin access required.</div>;
  }

  const statusTone = aiLive
    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
    : 'bg-amber-50 text-amber-800 border border-amber-200';

  return (
    <div className="pb-8">
      {/* ---- PAGE HEADER ---- */}
      <div className="max-w-6xl mx-auto px-5 pt-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-[#1D2B4F] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#EE6330]" /> AI Studio
            </h1>
            <p className="text-xs text-gray-500 mt-0.5 max-w-2xl">
              Connect one AI provider, then build or rebuild any client website — every industry — in 1 click.
            </p>
          </div>
          <button
            type="button"
            onClick={refreshAll}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-orange-200 bg-white text-[11px] font-bold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${statusTone}`}>
            {aiLive ? (
              <>
                <Check className="w-3.5 h-3.5" /> AI Active
              </>
            ) : aiPaused ? (
              <>
                <Info className="w-3.5 h-3.5" /> Builder paused
              </>
            ) : (
              <>
                <Info className="w-3.5 h-3.5" /> Not configured
              </>
            )}
          </span>
          <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
            {counts.total} clients
          </span>
          <span className="px-2 py-1 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
            {counts.live} live
          </span>
          <span className="px-2 py-1 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
            {counts.pending} draft / none
          </span>
          <span className="px-2 py-1 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
            {counts.locked} locked
          </span>
        </div>
      </div>

      {/* ---- SECTION MENU (sticky under the console bar) ---- */}
      <div className="sticky top-14 z-20 mt-3 border-y border-orange-100 bg-[#FFFDF9]/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-5 py-2 flex items-center gap-1.5 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                title={t.hint}
                className={`inline-flex items-center gap-1.5 shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition ${
                  active
                    ? 'bg-[#1D2B4F] text-white shadow-sm'
                    : 'bg-white text-slate-600 border border-orange-100 hover:text-[#EE6330]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-5 pt-4 space-y-4">
        {platformLocked && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800">
            Platform-wide AI lock is ON — every client build is refused. Turn it off under Limits &amp; Safety.
          </div>
        )}

        {/* ================= 1. AI PROVIDER ================= */}
        {tab === 'provider' && (
          <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#EE6330]" /> AI API Configuration
                </h2>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Stored once for the whole platform. Every tenant build uses this key.
                </p>
              </div>
              {settings?.api_key_masked && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {settings.api_key_masked}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-[#1D2B4F]">Provider</span>
                <select
                  value={form.provider}
                  onChange={(e) => chooseProvider(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                >
                  {(providers.length ? providers : [{ id: 'openai', label: 'OpenAI' }]).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block sm:col-span-2">
                <span className="text-xs font-semibold text-[#1D2B4F]">API Key</span>
                <div className="relative mt-1">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={form.api_key}
                    onChange={(e) => setForm((p) => ({ ...p, api_key: e.target.value }))}
                    placeholder={settings?.has_key ? 'Leave blank to keep current key' : 'sk-...'}
                    autoComplete="off"
                    className="w-full px-3 py-2 pr-10 rounded-xl border border-orange-200/80 bg-white text-sm font-mono text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-[#EE6330]"
                  >
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-[#1D2B4F]">Model</span>
                <input
                  type="text"
                  value={form.model}
                  onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
                  placeholder={activeProvider?.default_model || 'gpt-4o-mini'}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm font-mono text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                />
              </label>

              <label className="block sm:col-span-2 lg:col-span-3">
                <span className="text-xs font-semibold text-[#1D2B4F]">Base URL (OpenAI-compatible)</span>
                <input
                  type="text"
                  value={form.base_url}
                  onChange={(e) => setForm((p) => ({ ...p, base_url: e.target.value }))}
                  placeholder="https://api.openai.com/v1"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm font-mono text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                />
              </label>

              <label className="flex items-end gap-2 pb-2">
                <input
                  type="checkbox"
                  checked={Boolean(form.is_active)}
                  onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                  className="w-4 h-4 accent-[#EE6330]"
                />
                <span className="text-xs font-semibold text-[#1D2B4F]">Provider active (allow AI calls)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Settings
              </button>
              <button
                type="button"
                onClick={handleTest}
                disabled={testing || (!form.api_key && !settings?.has_key)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-orange-200 bg-white text-[#EE6330] text-xs font-semibold hover:bg-[#FFF7ED] transition disabled:opacity-50"
              >
                {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                Test Connection
              </button>
            </div>

            {/* TEST RESULT PANEL */}
            {testResult && (
              <div
                className={`rounded-xl border p-3.5 space-y-2 ${
                  testResult.ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-rose-200 bg-rose-50/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-white ${
                        testResult.ok ? 'bg-emerald-600' : 'bg-rose-600'
                      }`}
                    >
                      {testResult.ok ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                    </span>
                    <span className={`text-xs font-bold ${testResult.ok ? 'text-emerald-800' : 'text-rose-800'}`}>
                      {testResult.ok ? 'AI is working' : 'AI test failed'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTestResult(null)}
                    className="p-1 rounded-lg text-gray-400 hover:bg-white/60"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {testResult.ok ? (
                  <>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                      <span className="px-2 py-0.5 rounded-full bg-white text-emerald-700 border border-emerald-200">
                        {testResult.provider_label || testResult.provider}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white text-emerald-700 border border-emerald-200 font-mono">
                        {testResult.model}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white text-emerald-700 border border-emerald-200">
                        {testResult.latency_ms} ms
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200 font-mono truncate max-w-[220px]">
                        {testResult.base_url}
                      </span>
                      {testResult.using_unsaved_key && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                          unsaved key
                        </span>
                      )}
                    </div>
                    {testResult.sample?.hero_title && (
                      <div className="rounded-lg bg-white border border-emerald-100 p-2.5 space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Sample output</div>
                        <div className="text-xs font-bold text-[#1D2B4F]">{testResult.sample.hero_title}</div>
                        {testResult.sample.tagline && (
                          <div className="text-[11px] text-gray-600">“{testResult.sample.tagline}”</div>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1 text-[10px] text-gray-500">
                          <span>{testResult.sample.programs} services</span>
                          <span>·</span>
                          <span>{testResult.sample.gallery} highlights</span>
                          <span>·</span>
                          <span>{testResult.sample.faqs} FAQs</span>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-[11px] leading-relaxed text-rose-700 break-words">{testResult.error}</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= 2. CLIENT BUILDS ================= */}
        {tab === 'builds' && (
          <div className="bg-white border border-orange-100 rounded-2xl shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-2 px-5 py-3.5 border-b border-orange-100">
              <div>
                <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#EE6330]" /> Clients · 1-Click AI Build
                </h2>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Brief is pre-filled from the client record. Builds, quota, lock state and actions in one table.
                </p>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                {counts.total} CLIENTS
              </span>
            </div>

            {loadingSchools ? (
              <SkeletonList rows={6} />
            ) : clients.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-500">No clients yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-gray-400 border-b border-gray-100 bg-[#FFFDF9]">
                      <th className="py-2 pl-5 pr-3 font-bold">Client</th>
                      <th className="py-2 px-3 font-bold">Site</th>
                      <th className="py-2 px-3 font-bold">Plan</th>
                      <th className="py-2 px-3 font-bold">Used / Limit</th>
                      <th className="py-2 px-3 font-bold">State</th>
                      <th className="py-2 pr-5 pl-3 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {clients.map(({ item, row }) => {
                      const noPlan = Boolean(row) && !row.plan_assigned;
                      const locked = Boolean(row?.is_locked);
                      const pub = item.website?.is_published;
                      const category =
                        item.school?.business_category || item.school?.category || item.website?.category || 'school';
                      return (
                        <tr key={item.school.id} className="align-middle hover:bg-[#FFFDF9]">
                          <td className="py-2.5 pl-5 pr-3">
                            <div className="font-bold text-[#1D2B4F] truncate max-w-[230px]">
                              {item.school.school_name}
                            </div>
                            <div className="text-[10px] text-gray-500 truncate max-w-[230px]">
                              {categoryLabelFor(catalogItems, category) || category} · {item.school.city || 'India'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                pub
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : item.website?.exists
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {pub ? 'Live' : item.website?.exists ? 'Draft' : 'No site'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-gray-600">
                            {noPlan ? (
                              <span className="text-[10px] font-bold text-amber-800">No plan</span>
                            ) : row?.plan_name ? (
                              <div className="truncate max-w-[150px]">{row.plan_name}</div>
                            ) : (
                              <span className="text-[10px] text-gray-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-gray-600 whitespace-nowrap">
                            {row ? (
                              <>
                                {row.used_today} / {builder?.daily_limit ?? builderLimit} today
                                <div className="text-[10px] text-gray-400">{row.total_generations} total</div>
                              </>
                            ) : (
                              <span className="text-[10px] text-gray-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {locked ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600">
                                <Lock className="w-3 h-3" /> {row?.locked_by || 'locked'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600">
                                <LockOpen className="w-3 h-3" /> open
                              </span>
                            )}
                            {row?.unlock_requested_at && (
                              <div className="mt-1 inline-flex items-center rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[9px] font-black">
                                unlock requested
                              </div>
                            )}
                            {row?.completeness > 0 && (
                              <div className="text-[10px] text-gray-400 mt-0.5">{row.completeness}% complete</div>
                            )}
                          </td>
                          <td className="py-2.5 pr-5 pl-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {item.website?.public_path && (
                                <a
                                  href={item.website.public_path}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[10px] font-bold text-[#1D2B4F] hover:bg-slate-50"
                                >
                                  Preview
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => openGenerate(item)}
                                disabled={!aiLive}
                                title={
                                  !aiLive
                                    ? 'AI is not active — save a working key first'
                                    : 'Generate all pages with AI'
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-[10px] font-bold shadow-sm hover:opacity-95 disabled:opacity-40"
                              >
                                <Wand2 className="w-3 h-3" /> Generate
                              </button>
                              {row && (
                                <>
                                  {locked ? (
                                    <button
                                      type="button"
                                      onClick={() => builderAction(row.school_id, 'unlock')}
                                      disabled={builderBusy === `${row.school_id}:unlock`}
                                      className="px-2 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-[10px] font-bold hover:bg-emerald-100 disabled:opacity-50"
                                    >
                                      {builderBusy === `${row.school_id}:unlock` ? '…' : 'Unlock'}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => builderAction(row.school_id, 'lock')}
                                      disabled={builderBusy === `${row.school_id}:lock`}
                                      className="px-2 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[10px] font-bold hover:bg-rose-100 disabled:opacity-50"
                                    >
                                      {builderBusy === `${row.school_id}:lock` ? '…' : 'Lock'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => builderAction(row.school_id, 'reset')}
                                    disabled={builderBusy === `${row.school_id}:reset`}
                                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-[10px] font-bold hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    {builderBusy === `${row.school_id}:reset` ? '…' : 'Clear draft'}
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ================= 3. LIMITS & SAFETY ================= */}
        {tab === 'controls' && (
          <div className="space-y-4">
          <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#EE6330]" /> AI Builder Control · Daily Limit &amp; Lock
                </h2>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Cap how many AI generations each client can run per day, and stop the whole platform instantly.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-700">
                  {builder?.stats?.total_schools ?? 0} clients
                </span>
                <span className="px-2 py-1 rounded-full bg-amber-100 text-amber-800">
                  {builder?.stats?.used_today ?? 0} used today
                </span>
                <span className="px-2 py-1 rounded-full bg-rose-100 text-rose-700">
                  {builder?.stats?.locked ?? 0} locked
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <label className="block rounded-xl border border-orange-100 bg-[#FFFDF9] p-3">
                <span className="text-xs font-semibold text-[#1D2B4F]">Generations per client / day</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={builderLimit}
                  onChange={(e) => setBuilderLimit(e.target.value)}
                  className="mt-1 w-28 px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                />
              </label>
              <label className="flex items-start gap-2 rounded-xl border border-orange-100 bg-white p-3">
                <input
                  type="checkbox"
                  checked={builderOn}
                  onChange={(e) => setBuilderOn(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#EE6330]"
                />
                <span>
                  <span className="block text-xs font-semibold text-[#1D2B4F]">Allow 1-click AI builder</span>
                  <span className="block text-[10px] text-gray-500">Tenants can generate and rewrite their own site.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/60 p-3">
                <input
                  type="checkbox"
                  checked={platformLockOn}
                  onChange={(e) => setPlatformLockOn(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-rose-600"
                />
                <span>
                  <span className="block text-xs font-semibold text-rose-700">Lock ALL AI builds</span>
                  <span className="block text-[10px] text-rose-600/80">Platform-wide stop — blocks every client build.</span>
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={saveBuilderSettings}
                disabled={savingBuilder}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition disabled:opacity-60"
              >
                {savingBuilder ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Limits
              </button>
              <span className="text-[10px] text-gray-400">
                Locks and quota are applied per client from the Client Builds tab.
              </span>
            </div>
          </div>

          <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#EE6330]" /> AI Writing Quota by Plan
              </h2>
              <p className="text-[11px] text-gray-500 mt-0.5">
                AI writes content on all pages. One AI write covers the whole website, not a single page; below is the monthly quota per plan (0 = unlimited). Saving also updates the matching pricing bullet.
              </p>
            </div>
            {loadingQuotas ? (
              <p className="text-[11px] text-gray-400">Loading plans…</p>
            ) : planQuotas.length === 0 ? (
              <p className="text-[11px] text-gray-400">No plans found. Check Billing → Plans.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {planQuotas.map((plan, idx) => (
                  <label key={plan.code} className="block rounded-xl border border-orange-100 bg-[#FFFDF9] p-3">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1D2B4F]">{plan.name}</span>
                      <span className="text-[10px] font-bold text-gray-400">
                        {plan.custom_price ? 'Custom' : `₹${plan.price}`}
                      </span>
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={plan.ai_generations_per_month}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPlanQuotas((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, ai_generations_per_month: val } : p)),
                        );
                      }}
                      className="mt-1 w-28 px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                    />
                    <span className="block text-[10px] text-gray-400 mt-1">
                      {Number(plan.ai_generations_per_month) > 0
                        ? `${Number(plan.ai_generations_per_month)} full-site writes / month`
                        : 'Unlimited writes / month'}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={savePlanQuotas}
                disabled={savingQuotas || loadingQuotas || planQuotas.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition disabled:opacity-60"
              >
                {savingQuotas ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save Plan Quotas
              </button>
              <span className="text-[10px] text-gray-400">
                One AI write drafts content on all pages of the website.
              </span>
            </div>
          </div>
          </div>
        )}
      </div>

      {/* GENERATE MODAL */}
      {target && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 p-5 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-[#EE6330]" /> Generate Website · {target.school.school_name}
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Minimum details only — AI fills hero, about, services, admission/enquiry and gallery pages.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTarget(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {BRIEF_FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="text-xs font-semibold text-[#1D2B4F]">{f.label}</span>
                  <input
                    type="text"
                    value={brief[f.key] || ''}
                    onChange={(e) => setBrief((p) => ({ ...p, [f.key]: e.target.value }))}
                    placeholder={f.placeholder}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                  />
                </label>
              ))}
              <label className="block sm:col-span-2">
                <span className="text-xs font-semibold text-[#1D2B4F]">Extra Notes for AI</span>
                <textarea
                  rows={2}
                  value={brief.extra_notes || ''}
                  onChange={(e) => setBrief((p) => ({ ...p, extra_notes: e.target.value }))}
                  placeholder="e.g. focus on STEM, affiliation no, achievements"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 p-5 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setTarget(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleGenerate}
                disabled={generating}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm disabled:opacity-60"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Generating pages…
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" /> Generate Website
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
