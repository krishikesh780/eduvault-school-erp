import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Copy,
  FlaskConical,
  Loader2,
  MonitorPlay,
  Play,
  RotateCcw,
  Rocket,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { resolveFeatureIcon } from '../lib/featureIcons';
import { SkeletonPanel } from '../components/ui/Loading';
import PluginFormRunner from '../components/plugins/PluginFormRunner';

const STAGES = [
  { key: 'draft', label: 'Draft', hint: 'Being built — assignment blocked' },
  { key: 'testing', label: 'Testing', hint: 'Review in sandbox before release' },
  { key: 'live', label: 'Live', hint: 'Approved for clients' },
];

function timeAgo(iso) {
  if (!iso) return 'never';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} d ago`;
}

export default function AdminPluginDetailPage() {
  const { moduleKey } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const testCategory = (searchParams.get('category') || '').trim();
  const categoryQs = testCategory ? `?category=${encodeURIComponent(testCategory)}` : '';
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [savingStage, setSavingStage] = useState('');
  const [sandbox, setSandbox] = useState(null);
  const [opening, setOpening] = useState(false);
  const [busyClient, setBusyClient] = useState(null);
  const [assigning, setAssigning] = useState('');
  const [q, setQ] = useState('');
  const [onlyEnabled, setOnlyEnabled] = useState(false);
  const [audit, setAudit] = useState([]);
  const [tab, setTab] = useState('');
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, log] = await Promise.all([
        apiFetch(`/plugins/admin/registry/${moduleKey}${categoryQs}`),
        apiFetch(`/plugins/admin/registry/${moduleKey}/audit?limit=8`).catch(() => ({ items: [] })),
      ]);
      setData(res);
      setAudit(log.items || []);
    } catch (err) {
      toast.error(err.message || 'Could not load this plugin');
    } finally {
      setLoading(false);
    }
  }, [moduleKey, categoryQs]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setSandbox(null);
  }, [moduleKey, testCategory]);

  async function runTest() {
    setRunning(true);
    try {
      const res = await apiFetch(`/plugins/admin/registry/${moduleKey}/test`, { method: 'POST' });
      setData((prev) => (prev ? { ...prev, plugin: { ...prev.plugin, last_test: res.result, stage: res.stage } } : prev));
      if (res.result.status === 'ready') toast.success(`All ${res.result.total} checks passed`);
      else toast.warning(`${res.result.total - res.result.passed} check(s) need attention`);
      load();
    } catch (err) {
      toast.error(err.message || 'Self-test failed to run');
    } finally {
      setRunning(false);
    }
  }

  async function resetSandbox() {
    if (
      !window.confirm(
        'Delete every QA row this vertical created in its sandbox tenant? Real clients are not affected.',
      )
    ) {
      return;
    }
    setResetting(true);
    try {
      const res = await apiFetch(`/plugins/admin/registry/${moduleKey}/sandbox/reset${categoryQs}`, { method: 'POST' });
      toast.success(res.message || 'Sandbox data cleared');
      load();
    } catch (err) {
      toast.error(err.message || 'Could not clear the sandbox data');
    } finally {
      setResetting(false);
    }
  }

  async function setStage(stage) {
    setSavingStage(stage);
    try {
      await apiFetch(`/plugins/admin/registry/${moduleKey}/stage`, {
        method: 'PUT',
        body: JSON.stringify({ stage }),
      });
      setData((prev) => (prev ? { ...prev, plugin: { ...prev.plugin, stage } } : prev));
      toast.success(`Plugin marked ${stage}`);
      load();
    } catch (err) {
      toast.error(err.message || 'Could not change the stage');
    } finally {
      setSavingStage('');
    }
  }

  async function openSandbox() {
    setOpening(true);
    try {
      const res = await apiFetch(`/plugins/admin/registry/${moduleKey}/sandbox${categoryQs}`, { method: 'POST' });
      setSandbox(res.sandbox);
      toast.success(`Sandbox ready for ${res.sandbox.category_label}`);
    } catch (err) {
      toast.error(err.message || 'Could not open the sandbox');
    } finally {
      setOpening(false);
    }
  }

  async function toggleClient(client) {
    if (plugin?.stage === 'draft' && !window.confirm('This plugin is still a draft. Assign it to this client anyway?')) {
      return;
    }
    setBusyClient(client.id);
    try {
      await apiFetch(`/plugins/admin/registry/${moduleKey}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          school_ids: [client.id],
          enabled: !client.enabled,
          acknowledge_untested: plugin?.stage === 'draft',
        }),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              clients: prev.clients.map((c) => (c.id === client.id ? { ...c, enabled: !client.enabled } : c)),
            }
          : prev
      );
    } catch (err) {
      toast.error(err.message || 'Could not update access');
    } finally {
      setBusyClient(null);
    }
  }

  async function assignVisible(enabled) {
    const ids = visibleClients.map((c) => c.id);
    if (!ids.length) return;
    if (plugin?.stage === 'draft' && !window.confirm('This plugin is still a draft. Assign it to the visible clients anyway?')) {
      return;
    }
    setAssigning(enabled ? 'on' : 'off');
    try {
      const res = await apiFetch(`/plugins/admin/registry/${moduleKey}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          school_ids: ids,
          enabled,
          acknowledge_untested: plugin?.stage === 'draft',
        }),
      });
      toast.success(res.message);
      load();
    } catch (err) {
      toast.error(err.message || 'Could not update access');
    } finally {
      setAssigning('');
    }
  }

  const plugin = data?.plugin;
  const clients = data?.clients || [];
  const visibleClients = useMemo(() => {
    const term = q.trim().toLowerCase();
    return clients.filter((c) => {
      if (onlyEnabled && !c.enabled) return false;
      if (!term) return true;
      return `${c.name} ${c.category}`.toLowerCase().includes(term);
    });
  }, [clients, q, onlyEnabled]);

  if (loading && !data) {
    return (
      <div className="p-5 max-w-5xl mx-auto">
        <SkeletonPanel lines={8} />
      </div>
    );
  }
  if (!plugin) return null;

  const Icon = resolveFeatureIcon(plugin.icon);
  const lastTest = plugin.last_test;
  const checks = lastTest?.checks || [];
  const hasForm = Boolean(plugin.has_form && plugin.form);
  const activeTab = tab || (hasForm ? 'form' : 'console');

  return (
    <div className="p-5 max-w-5xl mx-auto space-y-4">
      <div>
        <Link to="/admin/plugins" className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-500 hover:text-[#1D2B4F]">
          <ArrowLeft className="w-3.5 h-3.5" /> All plugins
        </Link>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-orange-50 text-[#EE6330] flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-[#1D2B4F]">{plugin.label}</h1>
              <p className="text-[11px] text-gray-500">{plugin.summary}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <code className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{plugin.module_key}</code>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{plugin.path || 'no route'}</span>
                {data.categories.map((c) => (
                  <span key={c.key} className="text-[10px] px-1.5 py-0.5 rounded bg-orange-50 text-[#B4501F]">
                    {c.emoji ? `${c.emoji} ` : ''}
                    {c.label}
                  </span>
                ))}
                {data.categories.length > 1 ? (
                  <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#1D2B4F]">
                    Test in
                    <select
                      value={testCategory || data.active_category || data.categories[0]?.key || ''}
                      onChange={(e) => {
                        const next = e.target.value;
                        setSearchParams(next ? { category: next } : {});
                      }}
                      className="rounded-lg border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#1D2B4F]"
                    >
                      {data.categories.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {!plugin.is_active ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 font-semibold">deactivated</span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                window.open(
                  `/preview/start/${moduleKey}${
                    (testCategory || data.active_category)
                      ? `?category=${encodeURIComponent(testCategory || data.active_category)}`
                      : ''
                  }`,
                  '_blank',
                  'noopener',
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#1D2B4F]/20 bg-[#1D2B4F] text-xs font-semibold text-white hover:bg-[#111C3A]"
              title="Open the real client app for this vertical, signed in as its sandbox QA tenant, in a new tab."
            >
              <MonitorPlay className="w-3.5 h-3.5" /> Run this module
            </button>
            <button
              type="button"
              onClick={runTest}
              disabled={running}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm disabled:opacity-60"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />} Run self-test
            </button>
          </div>
        </div>
      </div>

      {/* Test form vs console */}
      <div className="flex items-center gap-1.5 border-b border-orange-100 pb-1">
        {[
          { key: 'form', label: 'Test form', icon: ClipboardList },
          { key: 'console', label: 'Console', icon: FlaskConical },
        ].map((t) => {
          const TabIcon = t.icon;
          const on = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-t-lg text-[11px] font-bold border-b-2 transition ${
                on
                  ? 'border-[#EE6330] text-[#B4501F] bg-orange-50/60'
                  : 'border-transparent text-gray-500 hover:text-[#1D2B4F]'
              }`}
            >
              <TabIcon className="w-3.5 h-3.5" /> {t.label}
              {t.key === 'form' && hasForm ? (
                <span className="text-[9px] px-1 rounded bg-emerald-100 text-emerald-700 font-bold">ready</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {activeTab === 'form' ? (
        <PluginFormRunner
          moduleKey={moduleKey}
          form={plugin.form}
          onSaved={load}
          category={testCategory || data.active_category || ''}
        />
      ) : (
        <>
      {/* Stage / lifecycle */}
      <div className="rounded-2xl border border-orange-100 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#1D2B4F]">Release stage</h2>
            <p className="text-[11px] text-gray-500">
              Only a <b>live</b> plugin should be handed to paying clients. Draft blocks assignment; testing warns.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {STAGES.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setStage(s.key)}
                disabled={!!savingStage || s.key === plugin.stage}
                title={s.hint}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                  s.key === plugin.stage
                    ? 'bg-[#1D2B4F] text-white border-[#1D2B4F]'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                {savingStage === s.key ? <Loader2 className="w-3 h-3 animate-spin inline" /> : null} {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Self-test */}
      <div className="rounded-2xl border border-orange-100 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-[#EE6330]" /> Contract self-test
            </h2>
            <p className="text-[11px] text-gray-500">
              Checks the running app: registry, catalog mapping, permission codes, owned tables, mounted APIs and deep probes.
            </p>
          </div>
          <span className="text-[10px] text-gray-400">
            {lastTest ? `last run ${timeAgo(lastTest.tested_at)} · ${lastTest.duration_ms} ms` : 'never run'}
          </span>
        </div>

        {!plugin.has_manifest ? (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            <b>No contract yet.</b> Add an entry in <code>backend/app/core/plugin_registry.py</code> to have this
            plugin&apos;s tables, permissions and API routes checked automatically.
          </div>
        ) : null}

        {lastTest ? (
          <>
            <div
              className={`mt-3 rounded-xl px-3 py-2 text-[11px] font-semibold flex items-center gap-1.5 ${
                lastTest.status === 'ready' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
              }`}
            >
              {lastTest.status === 'ready' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
              {lastTest.passed} of {lastTest.total} checks passed
            </div>
            <div className="mt-2 divide-y divide-gray-100">
              {checks.map((c) => (
                <div key={c.name} className="flex items-start gap-2 py-2">
                  {c.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-500 mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-[#1D2B4F]">{c.name}</div>
                    <div className={`text-[10px] ${c.ok ? 'text-gray-500' : 'text-rose-600'} break-words`}>{c.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-gray-500">
            Not tested yet. Run the self-test before assigning this plugin to a client.
          </div>
        )}

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
          {[
            { label: 'Tables', values: plugin.manifest.tables },
            { label: 'Permissions', values: plugin.manifest.permissions },
            { label: 'API prefixes', values: plugin.manifest.api_prefixes },
          ].map((block) => (
            <div key={block.label} className="rounded-xl border border-gray-100 p-2">
              <div className="font-bold uppercase tracking-wide text-gray-400">{block.label}</div>
              {block.values.length === 0 ? (
                <div className="text-gray-400 mt-0.5">—</div>
              ) : (
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {block.values.map((v) => (
                    <code key={v} className="px-1 py-0.5 rounded bg-slate-50 text-slate-600 break-all">
                      {v}
                    </code>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Sandbox */}
      <div className="rounded-2xl border border-orange-100 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-1.5">
              <Rocket className="w-4 h-4 text-[#EE6330]" /> Sandbox tenant
            </h2>
            <p className="text-[11px] text-gray-500">
              A clearly-labelled QA tenant with this vertical&apos;s modules switched on. Real clients stay untouched.
            </p>
          </div>
          <button
            type="button"
            onClick={openSandbox}
            disabled={opening}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-orange-200 bg-orange-50 text-[11px] font-bold text-[#B4501F] hover:bg-orange-100 disabled:opacity-60"
          >
            {opening ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FlaskConical className="w-3.5 h-3.5" />}
            {data.sandbox ? 'Rotate sandbox login' : 'Open sandbox'}
          </button>
        </div>
        {sandbox ? (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 space-y-1">
            <div className="text-[11px] font-bold text-emerald-800">
              {sandbox.name} · {sandbox.category_label}
            </div>
            <div className="text-[11px] text-emerald-900">
              Login <code className="bg-white/70 px-1 rounded">{sandbox.email}</code> / password{' '}
              <code className="bg-white/70 px-1 rounded">{sandbox.password}</code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(`${sandbox.email} / ${sandbox.password}`);
                  toast.success('Credentials copied');
                }}
                className="ml-1.5 inline-flex items-center gap-1 text-[10px] font-semibold underline"
              >
                <Copy className="w-3 h-3" /> copy
              </button>
            </div>
            <div className="text-[10px] text-emerald-700">
              Then open <code>{sandbox.module_path}</code> after logging in. Password is shown once.
              {sandbox.preview_url ? (
                <>
                  {' '}
                  <a href={sandbox.preview_url} target="_blank" rel="noopener noreferrer" className="underline">
                    Preview the sandbox site
                  </a>{' '}
                  (private link, the site is not published).
                </>
              ) : null}
            </div>
          </div>
        ) : data.sandbox ? (
          <div className="mt-3 text-[11px] text-gray-500">
            Sandbox <code>{data.sandbox.email}</code> already exists — rotate its login to test the UI.
          </div>
        ) : (
          <div className="mt-3 text-[11px] text-gray-500">No sandbox opened for this category yet.</div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-[10px] text-slate-500">
            Testing writes real rows into this QA tenant. Clear them before a demo.
          </div>
          <button
            type="button"
            onClick={resetSandbox}
            disabled={resetting}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            {resetting ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
            Reset sandbox data
          </button>
        </div>
      </div>

      {/* Assignment */}
      <div className="rounded-2xl border border-orange-100 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#EE6330]" /> Client access
            </h2>
            <p className="text-[11px] text-gray-500">
              {clients.filter((c) => c.enabled).length} of {clients.length} client(s) have this plugin enabled.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => assignVisible(true)}
              disabled={!!assigning || visibleClients.length === 0}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold disabled:opacity-50"
            >
              {assigning === 'on' ? <Loader2 className="w-3 h-3 animate-spin inline" /> : null} Enable visible
            </button>
            <button
              type="button"
              onClick={() => assignVisible(false)}
              disabled={!!assigning || visibleClients.length === 0}
              className="px-3 py-1.5 rounded-xl border border-gray-200 text-[11px] font-bold text-gray-600 disabled:opacity-50"
            >
              {assigning === 'off' ? <Loader2 className="w-3 h-3 animate-spin inline" /> : null} Disable visible
            </button>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 w-4 h-4 text-gray-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search clients…"
              className="w-full rounded-xl border border-gray-200 pl-8 pr-3 py-2 text-xs outline-none focus:border-[#EE6330]"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-gray-600">
            <input type="checkbox" checked={onlyEnabled} onChange={(e) => setOnlyEnabled(e.target.checked)} className="rounded border-gray-300" />
            Only enabled
          </label>
        </div>

        <div className="mt-2 max-h-80 overflow-y-auto divide-y divide-gray-100 rounded-xl border border-gray-100">
          {visibleClients.length === 0 ? (
            <div className="p-6 text-center text-[11px] text-gray-400">No client matches.</div>
          ) : (
            visibleClients.map((c) => (
              <label key={c.id} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={c.enabled}
                  disabled={busyClient === c.id}
                  onChange={() => toggleClient(c)}
                  className="rounded border-gray-300"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-[#1D2B4F] truncate">{c.name}</div>
                  <div className="text-[10px] text-gray-400">
                    {c.category}
                    {c.category_match ? ' · category fit' : ' · other category'}
                    {c.is_active ? '' : ' · inactive'}
                  </div>
                </div>
                {busyClient === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400" /> : null}
              </label>
            ))
          )}
        </div>
      </div>

      {/* Audit */}
      {audit.length > 0 ? (
        <div className="rounded-2xl border border-orange-100 bg-white p-4">
          <h2 className="text-sm font-bold text-[#1D2B4F]">Recent platform actions</h2>
          <div className="mt-2 space-y-1.5">
            {audit.map((row) => (
              <div key={row.id} className="flex items-start justify-between gap-2 text-[10px]">
                <span className="text-gray-600">
                  <b className="text-[#1D2B4F]">{row.action}</b>{' '}
                  {row.meta?.enabled !== undefined ? `· ${row.meta.enabled ? 'enabled' : 'disabled'} · ${row.meta.changed ?? 0} changed` : ''}
                  {row.meta?.stage ? `· ${row.meta.stage}` : ''}
                  {row.meta?.status ? `· ${row.meta.status}` : ''}
                </span>
                <span className="text-gray-400 shrink-0">{timeAgo(row.at)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
        </>
      )}
    </div>
  );
}
