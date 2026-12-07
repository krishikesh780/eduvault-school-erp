import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Blocks, Loader2, PackagePlus, Save, ShieldCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../api/client';
import { resolveFeatureIcon } from '../../lib/featureIcons';

// Stable section order for the plugin grid — unknown groups keep DB sort order.
const GROUP_ORDER = ['Campus', 'Operations', 'Members', 'Finance', 'Growth', 'Communication', 'Business'];

// Quotas where 0 means "not included" instead of "unlimited" (mirrors the backend).
const ZERO_MEANS_NONE = new Set(['custom_domains']);

function limitValueText(key, value, quota) {
  if (typeof value === 'boolean') return value ? 'included' : 'off';
  const num = Number(value || 0);
  const label = (quota?.label || key.replace(/_/g, ' ')).toLowerCase();
  if (key === 'staff_seats' && num === 0) return 'Unlimited seats';
  if (ZERO_MEANS_NONE.has(key)) return `${num} ${label}`;
  return num === 0 ? `Unlimited ${label}` : `${num} ${label}`;
}

function groupByLabel(rows) {
  const map = new Map();
  rows.forEach((m) => {
    const key = m.group_label || 'Modules';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(m);
  });
  return [...map.entries()].sort((a, b) => {
    const ai = GROUP_ORDER.indexOf(a[0]);
    const bi = GROUP_ORDER.indexOf(b[0]);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
}

/** One installable module — the checkbox is the per-tenant install switch. */
function ModuleCard({ m, checked, onToggle }) {
  const Icon = resolveFeatureIcon(m.icon);
  const state = !m.is_active
    ? 'blocked'
    : m.override === null || m.override === undefined
      ? 'inherited'
      : m.override
        ? 'overridden'
        : 'off';
  const tone =
    state === 'blocked'
      ? 'text-rose-500'
      : state === 'overridden'
        ? 'text-amber-600'
        : state === 'off'
          ? 'text-gray-400'
          : 'text-emerald-600';
  return (
    <label
      className={`flex items-start gap-2 px-2 py-1.5 rounded-md border cursor-pointer transition-colors ${
        checked ? 'border-emerald-200 bg-emerald-50/60' : 'border-orange-200/70 bg-white hover:bg-orange-50/40'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={!m.is_active || m.plan_included === false}
        onChange={(e) => onToggle(m.module_key, e.target.checked)}
        className="mt-0.5 accent-[#1D2B4F] shrink-0"
      />
      <span className={`mt-0.5 shrink-0 ${checked ? 'text-[#1D2B4F]' : 'text-gray-400'}`}>
        <Icon className="w-3.5 h-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1">
          <span className="truncate text-[11px] font-semibold text-[#1D2B4F]">{m.label}</span>
          {m.recommended && (
            <span className="shrink-0 text-[9px] font-bold uppercase text-amber-600">fit</span>
          )}
          {m.plan_included === false && (
            <span className="shrink-0 rounded bg-indigo-50 px-1 text-[9px] font-bold uppercase text-indigo-600">plan</span>
          )}
        </span>
        <span className="block truncate text-[10px] text-gray-500" title={m.description}>
          {m.description || m.path || 'Built-in module'}
        </span>
        <span className="mt-0.5 flex items-center gap-1.5">
          <span className="text-[9px] font-semibold uppercase tracking-wide text-gray-400">
            {m.group_label}
          </span>
          <span className={`text-[9px] font-bold uppercase ${tone}`}>{state}</span>
        </span>
        {m.limits && Object.keys(m.limits).length > 0 && (
          <span className="mt-0.5 flex flex-wrap items-center gap-1">
            {m.limits.themes_available !== undefined && (
              <span className="rounded bg-amber-50 px-1 text-[9px] font-bold text-amber-700">
                {m.limits.themes_available === 0 ? 'All' : m.limits.themes_available} themes
              </span>
            )}
            {m.limits.theme_edits_per_month !== undefined && (
              <span className="rounded bg-amber-50 px-1 text-[9px] font-bold text-amber-700">
                {m.limits.theme_edits_per_month === 0 ? 'Unlimited' : m.limits.theme_edits_per_month} edits/mo
              </span>
            )}
          </span>
        )}
      </span>
    </label>
  );
}

/**
 * Clients → Access: the one place a Super Admin assigns every layer at once —
 * plan, modules, roles and limit overrides — with the resolved result shown per
 * cell (inherited / overridden / blocked). Backend stays authoritative.
 */
export default function ClientAccessPanel({ schoolId, mode = 'full' }) {
  const [catalog, setCatalog] = useState(null);
  const [data, setData] = useState(null);
  const [modules, setModules] = useState([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    if (!schoolId) return;
    setBusy(true);
    Promise.all([
      apiFetch('/admin/access/catalog'),
      apiFetch(`/admin/clients/${schoolId}/access`),
    ])
      .then(([cat, acc]) => {
        setCatalog(cat);
        setData(acc);
        setModules((acc.matrix?.modules || []).filter((m) => m.effective).map((m) => m.module_key));
        setError('');
      })
      .catch((e) => setError(e?.message || 'Could not load the access matrix.'))
      .finally(() => setBusy(false));
  };

  useEffect(load, [schoolId]);

  const moduleRows = data?.matrix?.modules || [];
  const category = data?.matrix?.category || {};
  const plan = data?.matrix?.plan || {};
  const catalogLimits = catalog?.limits || {};
  const quotaByKey = useMemo(
    () => Object.fromEntries((catalogLimits.quotas || []).map((row) => [row.key, row])),
    [catalogLimits],
  );
  const featureByKey = useMemo(
    () => Object.fromEntries((catalogLimits.features || []).map((row) => [row.key, row])),
    [catalogLimits],
  );
  // Built-in plugins = platform modules that ship for this business category.
  const builtinRows = useMemo(() => moduleRows.filter((m) => m.builtin), [moduleRows]);
  const otherRows = useMemo(() => moduleRows.filter((m) => !m.builtin), [moduleRows]);
  const toggleModule = (key, on) =>
    setModules((prev) => (on ? [...prev, key] : prev.filter((k) => k !== key)));
  const enabledCount = moduleRows.filter((m) => modules.includes(m.module_key)).length;

  const save = async () => {
    setSaving(true);
    try {
      const res = await apiFetch(`/admin/clients/${schoolId}/access`, {
        method: 'PUT',
        body: JSON.stringify({ modules }),
      });
      toast.success(`Access saved for ${res?.matrix?.client?.name || 'client'}.`);
      load();
    } catch (e) {
      toast.error(e?.message || 'Could not save access.');
    } finally {
      setSaving(false);
    }
  };

  if (busy && !data) {
    return (
      <div className="flex items-center gap-2 text-xs text-gray-500 py-8 justify-center">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading access matrix…
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex items-start gap-2 text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-3">
        <AlertCircle className="w-4 h-4 shrink-0" /> {error}
      </div>
    );
  }
  if (!data) return null;

  const limits = plan.limits || {};
  const planAssigned = plan.assigned !== false;
  const planModuleKeys = new Set(plan.modules || []);
  const moduleCaps = plan.module_limits || {};
  const blockedByPlan = moduleRows.filter(
    (m) => planAssigned && planModuleKeys.size > 0 && !planModuleKeys.has(m.module_key),
  ).length;

  return (
    <div className="space-y-3">
      {!planAssigned && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          <span className="font-bold">No plan assigned.</span> Every module and limit resolves to “off” until
          this client gets a plan — assign one under Billing, then re-open this panel.
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[#1D2B4F]">Access &amp; permissions</h4>
          <p className="text-[11px] text-gray-500">
            Plan · modules · roles · limits — resolved server-side. UI only hides; the API enforces.
          </p>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving || !planAssigned}
          title={planAssigned ? 'Save module switches' : 'Assign a plan first'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2B4F] text-white text-[11px] font-semibold disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save access
        </button>
      </div>

      <div className={`grid grid-cols-1 gap-2 ${mode === 'modules' ? '' : 'lg:grid-cols-3'}`}>
        {mode !== 'modules' && (
          <div className="rounded-lg border border-orange-200/70 bg-white p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500">
              <ShieldCheck className="w-3.5 h-3.5" /> Plan
            </div>
            <div className="text-xs font-semibold text-[#1D2B4F]">{plan.name || 'No plan assigned'}</div>
            <div className="text-[11px] text-gray-500">
              Status: {plan.status || 'none'}
              {plan.renews_on ? ` · renews ${plan.renews_on}` : ''}
            </div>
            <div className="space-y-1">
              {Object.entries(limits)
                .filter(([key]) => quotaByKey[key])
                .map(([key, value]) => (
                  <div key={key} className="flex items-center justify-between text-[11px] text-gray-600" title={quotaByKey[key]?.hint}>
                    <span className="truncate">{quotaByKey[key]?.label || key}</span>
                    <span className="font-semibold text-[#1D2B4F]">{limitValueText(key, value, quotaByKey[key])}</span>
                  </div>
                ))}
            </div>
            {Object.entries(moduleCaps).length > 0 && (
              <div className="space-y-1 border-t border-orange-50 pt-1.5">
                {Object.entries(moduleCaps).map(([module, caps]) => (
                  <div key={module} className="text-[10px] text-gray-500">
                    <span className="font-bold uppercase tracking-wide text-gray-400">{module}</span>
                    <span className="ml-1">
                      {Object.entries(caps || {})
                        .map(([capKey, capValue]) => limitValueText(capKey, capValue, quotaByKey[capKey]))
                        .join(' · ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1 border-t border-orange-50 pt-1.5">
              {Object.entries(limits)
                .filter(([key, value]) => featureByKey[key] && value)
                .map(([key]) => (
                  <span key={key} className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700">
                    {featureByKey[key]?.label || key}
                  </span>
                ))}
              {!Object.entries(limits).some(([key, value]) => featureByKey[key] && value) && (
                <span className="text-[10px] text-gray-400">No premium features.</span>
              )}
            </div>
          </div>
        )}

        <div
          className={`rounded-lg border border-orange-200/70 bg-white p-3 space-y-2.5 ${
            mode === 'modules' ? '' : 'lg:col-span-2'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500">
              <Blocks className="w-3.5 h-3.5" /> Modules
              <span className="normal-case font-semibold tracking-normal text-gray-400">
                {enabledCount}/{moduleRows.length} installed
              </span>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-gray-400">
              {blockedByPlan > 0 && (
                <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-600">
                  {blockedByPlan} not in plan
                </span>
              )}
              <span>
                {category.emoji} {category.label}
                {category.builtin_count ? ` · ${category.builtin_count} built-in` : ''}
              </span>
            </div>
          </div>

          {category.blurb && (
            <p className="text-[10px] text-gray-500">{category.blurb}</p>
          )}

          {/* ── 1. Built-in plugins for this business category ── */}
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
              Built-in for {category.label || 'this category'}
            </div>
            {builtinRows.length === 0 ? (
              <p className="text-[11px] text-gray-500">
                This category has no vertical modules yet — only platform modules are available below.
              </p>
            ) : (
              groupByLabel(builtinRows).map(([group, rows]) => (
                <div key={group}>
                  <div className="text-[9px] font-bold uppercase tracking-wide text-[#EE6330]/80 mb-1">{group}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {rows.map((m) => (
                      <ModuleCard
                        key={m.module_key}
                        m={m}
                        checked={modules.includes(m.module_key)}
                        onToggle={toggleModule}
                      />
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* ── 2. Platform-wide plugins this vertical does not ship ── */}
          {otherRows.length > 0 && (
            <details className="rounded-md border border-orange-200/60 bg-[#FFFDF9] px-2 py-1.5">
              <summary className="cursor-pointer text-[10px] font-bold uppercase tracking-wide text-gray-500">
                Also available ({otherRows.length}) — not built for this category
              </summary>
              <div className="mt-1.5 space-y-2">
                {groupByLabel(otherRows).map(([group, rows]) => (
                  <div key={group}>
                    <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400 mb-1">{group}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                      {rows.map((m) => (
                        <ModuleCard
                          key={m.module_key}
                          m={m}
                          checked={modules.includes(m.module_key)}
                          onToggle={toggleModule}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* ── 3. Plugin slot reserved for future modules ── */}
          <div className="rounded-lg border border-dashed border-orange-300 bg-orange-50/40 p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#B45309]">
              <PackagePlus className="w-3.5 h-3.5" /> More module plugins — coming soon
            </div>
            <p className="mt-0.5 text-[10px] text-amber-900/80">
              Every module is a plugin in the database, not a code branch. New ones land in this
              list for their business category and are switched on per client — no redeploy, no
              client-side change.
            </p>
            <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1">
              {['Next module', 'Future module'].map((slot) => (
                <div
                  key={slot}
                  className="flex items-center gap-2 rounded-md border border-dashed border-orange-200 bg-white/60 px-2 py-1.5"
                >
                  <span className="shrink-0 text-gray-300">
                    <PackagePlus className="w-3.5 h-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-semibold text-gray-400">{slot}</span>
                    <span className="block text-[10px] text-gray-400">
                      Plugin slot — added here when released
                    </span>
                  </span>
                  <span className="shrink-0 rounded border border-orange-200 bg-orange-50 px-1 py-0.5 text-[9px] font-bold uppercase text-[#B45309]">
                    soon
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {mode !== 'modules' && (
        <div className="rounded-lg border border-orange-200/70 bg-white p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500">
            <Users className="w-3.5 h-3.5" /> Staff roles
          </div>
          <div className="mt-2 space-y-1">
            {(data.matrix?.staff || []).length === 0 && (
              <div className="text-[11px] text-gray-500">No staff accounts yet.</div>
            )}
            {(data.matrix?.staff || []).map((s) => (
              <div key={s.staff_id} className="flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
                <span className="font-semibold text-[#1D2B4F]">{s.name}</span>
                <span className="text-gray-400">{s.email}</span>
                {(s.roles || []).map((r) => (
                  <span key={r} className="px-1.5 py-0.5 rounded bg-orange-50 text-[10px] font-semibold text-[#B45309]">
                    {r}
                  </span>
                ))}
                <span className="text-gray-400">· {s.permissions?.length || 0} permissions</span>
                {s.has_login === false && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-500">
                    no login
                  </span>
                )}
                {s.is_active === false && (
                  <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-rose-600">
                    inactive
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
