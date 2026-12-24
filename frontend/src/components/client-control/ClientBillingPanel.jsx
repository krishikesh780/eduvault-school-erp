import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, CreditCard, Layers, Loader2, Save, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../../api/client';
import { SkeletonPanel } from '../ui/Loading';
import { cardLines } from '../../lib/planCard';

const ZERO_MEANS_NONE = new Set(['custom_domains']);

function limitText(key, value, quota) {
  const num = Number(value || 0);
  const label = (quota?.label || key.replace(/_/g, ' ')).toLowerCase();
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (ZERO_MEANS_NONE.has(key)) return `${num} ${label}`;
  if (num === 0) return `Unlimited ${label}`;
  return `${num} ${label}`;
}

/** Clients → Billing & Plan: assign / change the client's plan in one place. */
export default function ClientBillingPanel({ schoolId }) {
  const [data, setData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [cycles, setCycles] = useState([]);
  const [form, setForm] = useState({
    planId: '',
    cycle: 'monthly',
    price: '',
    status: 'active',
    renewsOn: '',
    autoRenew: true,
  });
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    if (!schoolId) return;
    setBusy(true);
    Promise.all([apiFetch(`/admin/billing/clients/${schoolId}`), apiFetch('/admin/billing/plans')])
      .then(([detail, planRes]) => {
        setData(detail);
        setPlans(planRes?.items || planRes?.plans || []);
        setCycles(
          Array.isArray(planRes?.cycles)
            ? planRes.cycles
            : Object.entries(planRes?.cycles || {}).map(([id, cfg]) => ({ id, label: cfg?.label || id })),
        );
        const sub = detail?.subscription || {};
        setForm({
          planId: sub.plan_id ? String(sub.plan_id) : '',
          cycle: sub.billing_cycle || 'monthly',
          price: Number(sub.price_minor || 0) ? String(Number(sub.price_minor) / 100) : '',
          status: sub.status || 'active',
          renewsOn: sub.renews_on || '',
          autoRenew: sub.auto_renew !== false,
        });
        setError('');
      })
      .catch((e) => setError(e?.message || 'Could not load billing.'))
      .finally(() => setBusy(false));
  };

  useEffect(load, [schoolId]);

  const sub = data?.subscription || {};
  const ent = data?.entitlements || {};
  const limits = ent.limits || {};
  const catalog = ent.catalog || {};
  const quotaByKey = useMemo(
    () => Object.fromEntries((catalog.quotas || []).map((row) => [row.key, row])),
    [catalog],
  );
  const featureByKey = useMemo(
    () => Object.fromEntries((catalog.features || []).map((row) => [row.key, row])),
    [catalog],
  );
  const plan = plans.find((p) => String(p.id) === String(form.planId)) || null;
  const unassigned = !form.planId;

  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        // Explicit null returns the client to Free, the same floor expiry uses.
        plan_id: form.planId ? Number(form.planId) : null,
        billing_cycle: form.cycle,
        auto_renew: Boolean(form.autoRenew),
      };
      // Status only makes sense while a plan exists; unassigning pauses it.
      if (form.planId) payload.status = form.status;
      if (form.renewsOn) payload.renews_on = form.renewsOn;
      // Blank = keep the plan price; a number = negotiated override.
      if (form.price !== '') payload.price = Number(form.price);
      await apiFetch(`/admin/billing/clients/${schoolId}/subscription`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      toast.success(unassigned ? 'Client returned to Free Trial.' : 'Plan assigned.');
      load();
    } catch (e) {
      toast.error(e?.message || 'Could not save the plan.');
    } finally {
      setSaving(false);
    }
  };

  const clearPrice = async () => {
    setSaving(true);
    try {
      await apiFetch(`/admin/billing/clients/${schoolId}/subscription`, {
        method: 'PUT',
        body: JSON.stringify({ price_minor: Number(plan?.price_minor || 0) }),
      });
      toast.success('Price reset to the plan price.');
      load();
    } catch (e) {
      toast.error(e?.message || 'Could not reset the price.');
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="flex items-start gap-2 text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-3">
        <AlertCircle className="w-4 h-4 shrink-0" /> {error}
      </div>
    );
  }
  if (busy && !data) {
    return <SkeletonPanel lines={5} />;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-1.5">
          <CreditCard className="w-4 h-4" /> Plan &amp; entitlements
        </h4>
        <a href="/admin/billing" className="text-[11px] font-semibold text-[#B45309] hover:underline">
          Billing desk →
        </a>
      </div>

      {unassigned && (
        <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
          Saving this choice returns the client to Free Trial.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <label className="block sm:col-span-2">
          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Plan</span>
          <select
            value={form.planId}
            onChange={(e) => setForm((prev) => ({ ...prev, planId: e.target.value }))}
            className="mt-1 w-full px-2 py-1.5 text-xs border border-orange-200 rounded-lg bg-white"
          >
            <option value="">Return to Free Trial</option>
            {plans.filter((p) => p.is_active).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.custom_price ? '(custom)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Cycle</span>
          <select
            value={form.cycle}
            onChange={(e) => setForm((prev) => ({ ...prev, cycle: e.target.value }))}
            className="mt-1 w-full px-2 py-1.5 text-xs border border-orange-200 rounded-lg bg-white"
          >
            {(cycles.length ? cycles : [{ id: 'monthly', label: 'Monthly' }]).map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Status</span>
          <select
            value={form.status}
            onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value }))}
            className="mt-1 w-full px-2 py-1.5 text-xs border border-orange-200 rounded-lg bg-white"
          >
            {['active', 'trial', 'past_due', 'paused', 'cancelled'].map((s) => (
              <option key={s} value={s}>{s.replace('_', ' ')}</option>
            ))}
          </select>
        </label>
        <label className="block sm:col-span-2">
          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
            Price override {plan && !plan.custom_price ? `(list ₹${plan.price})` : ''}
          </span>
          <div className="mt-1 flex items-center gap-1">
            <input
              value={form.price}
              onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
              inputMode="decimal"
              placeholder="plan price"
              className="w-full px-2 py-1.5 text-xs border border-orange-200 rounded-lg"
            />
            {sub.price_minor > 0 && form.price !== '' && (
              <button
                type="button"
                onClick={clearPrice}
                disabled={saving}
                className="shrink-0 rounded-lg border border-slate-200 px-2 py-1.5 text-[10px] font-semibold text-slate-500"
              >
                Reset
              </button>
            )}
          </div>
        </label>
        <label className="block">
          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Renews on</span>
          <input
            type="date"
            value={form.renewsOn}
            onChange={(e) => setForm((prev) => ({ ...prev, renewsOn: e.target.value }))}
            className="mt-1 w-full px-2 py-1.5 text-xs border border-orange-200 rounded-lg"
          />
        </label>
        <label className="flex items-end gap-2 pb-1 text-[11px] font-semibold text-gray-600">
          <input
            type="checkbox"
            checked={form.autoRenew}
            onChange={(e) => setForm((prev) => ({ ...prev, autoRenew: e.target.checked }))}
            className="h-3.5 w-3.5 accent-[#1D2B4F]"
          />
          Auto-renew
        </label>
      </div>

      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2B4F] text-white text-[11px] font-semibold disabled:opacity-50"
      >
        {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
        {unassigned ? 'Remove plan' : 'Assign plan'}
      </button>

      {Number(sub.discount_percent || 0) > 0 && (
        <div className="text-[10px] text-slate-500">Negotiated discount: {sub.discount_percent}%</div>
      )}

      <div className="rounded-lg border border-orange-200/70 bg-white p-3">
        <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-1">Effective entitlements</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
          {Object.entries(limits).filter(([key, value]) => quotaByKey[key] && !(key === 'theme_edits_per_month' && !limits.theme_editor)).map(([key, value]) => (
            <div key={key} className="flex items-center justify-between text-[11px] text-gray-600" title={quotaByKey[key]?.hint}>
              <span className="truncate">{quotaByKey[key]?.label || key}</span>
              <span className="font-semibold text-[#1D2B4F]">{limitText(key, value, quotaByKey[key])}</span>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-orange-50 pt-2">
          {Object.entries(limits).filter(([key, value]) => featureByKey[key] && value).map(([key]) => (
            <span key={key} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
              {featureByKey[key]?.label || key}
            </span>
          ))}
          {!Object.entries(limits).some(([key, value]) => featureByKey[key] && value) && (
            <span className="text-[10px] text-slate-400">No premium features switched on.</span>
          )}
        </div>
        {(() => {
          const { included, excluded } = cardLines(plan || {});
          if (!included.length && !excluded.length) return null;
          return (
            <div className="mt-2 border-t border-orange-50 pt-2">
              <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-1">
                {plan.name} card shows
              </div>
              <ul className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-2">
                {included.map((line) => (
                  <li key={line} className="flex items-start gap-1 text-[10px] text-slate-600">
                    <Check className="mt-0.5 h-2.5 w-2.5 shrink-0 text-emerald-500" />
                    {line}
                  </li>
                ))}
                {excluded.map((line) => (
                  <li key={`out-${line}`} className="flex items-start gap-1 text-[10px] text-slate-400">
                    <X className="mt-0.5 h-2.5 w-2.5 shrink-0 text-amber-400" />
                    <span className="line-through decoration-amber-300">{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })()}
      </div>

      <div className="rounded-lg border border-orange-200/70 bg-white p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-500">
            <Layers className="w-3 h-3" /> Modules from this plan
          </div>
          <span className="text-[10px] text-gray-400">
            {(ent.modules || []).length ? `${ent.modules.length} included` : 'category built-ins'}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {(ent.modules || []).map((key) => (
            <span key={key} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
              {ent.module_labels?.[key] || key.replace(/_/g, ' ')}
            </span>
          ))}
          {!(ent.modules || []).length && (
            <span className="text-[10px] text-slate-400">
              No plan → nothing included. Assign a plan to switch modules on.
            </span>
          )}
        </div>
        {Object.keys(ent.module_limits || plan?.module_limits || {}).length > 0 && (
          <div className="mt-2 space-y-1 border-t border-orange-50 pt-2">
            {Object.entries(ent.module_limits || plan?.module_limits || {}).map(([module, caps]) => (
              <div key={module} className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600">
                <span className="font-bold uppercase tracking-wide text-slate-400">{ent.module_labels?.[module] || module}</span>
                {Object.entries(caps || {}).map(([capKey, capValue]) => (
                  <span key={capKey} className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700">
                    {limitText(capKey, capValue, quotaByKey[capKey])}
                  </span>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
