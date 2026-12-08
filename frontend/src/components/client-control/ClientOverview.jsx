import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Gauge, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { SkeletonPanel } from '../ui/Loading';

const meter = (used, limit, label) => {
  const num = Number(limit) || 0;
  const unlimited = num >= 999999 || num < 0;
  const pct = unlimited ? 0 : Math.min(100, Math.round((Number(used || 0) / Math.max(num, 1)) * 100));
  const hot = !unlimited && pct >= 90;
  return { label, used: Number(used || 0), limit: num, unlimited, pct, hot };
};

/** Client Control → 1 Overview: one call replaces three merged payloads. */
export default function ClientOverview({ schoolId, onJump }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    if (!schoolId) return;
    setBusy(true);
    apiFetch(`/admin/clients/${schoolId}/control`)
      .then((res) => {
        setData(res);
        setError('');
      })
      .catch((e) => setError(e?.message || 'Could not load the client overview.'))
      .finally(() => setBusy(false));
  };

  useEffect(load, [schoolId]);

  if (busy && !data) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <SkeletonPanel lines={3} />
        <SkeletonPanel lines={3} />
        <SkeletonPanel lines={2} />
        <SkeletonPanel lines={2} />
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

  const limits = data.plan?.limits || {};
  const usage = data.usage || {};
  const hasPlan = Boolean(data.plan?.plan_id || data.plan?.id);
  const meters = [
    meter(usage.theme_edits_used, limits.theme_edits_per_month, 'Theme edits / month'),
    meter(usage.ai_builds_used, limits.ai_generations_per_month, 'AI builds / month'),
    meter(data.seats?.used, limits.staff_seats, 'Staff seats'),
  ];
  const published = Boolean(data.website?.is_published);
  const site = data.website || {};
  const themeText = site.theme_label
    ? `${site.theme_label}${site.theme_category && site.theme_category !== data.client.category ? ` · ${site.theme_category}` : ''}`
    : site.theme_key || '—';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-bold text-[#1D2B4F]">Client health</h4>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-500 hover:text-[#1D2B4F]"
        >
          <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          ['Status', data.client.status || 'active'],
          ['Plan', data.plan?.name || 'No plan assigned'],
          ['Renews', data.plan?.renews_on || '—'],
          ['Category', data.client.category_label || data.client.category],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-orange-200/70 bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{label}</div>
            <div className="text-xs font-semibold text-[#1D2B4F] truncate">{value}</div>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-orange-200/70 bg-white p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500">
          <Gauge className="w-3.5 h-3.5" /> Plan usage
        </div>
        {!hasPlan ? (
          <p className="text-[11px] text-gray-500">
            No plan assigned — monthly caps are not enforced. Assign a plan in{' '}
            <button type="button" onClick={() => onJump?.('billing')} className="font-semibold text-[#B45309] hover:underline">
              Billing &amp; Plan
            </button>
            .
          </p>
        ) : (
          meters.map((m) => (
            <div key={m.label}>
              <div className="flex items-center justify-between text-[11px] text-gray-600">
                <span>{m.label}</span>
                <span className={`font-semibold ${m.hot ? 'text-rose-600' : 'text-[#1D2B4F]'}`}>
                  {m.unlimited ? `${m.used} / unlimited` : `${m.used} / ${m.limit}`}
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-orange-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${m.hot ? 'bg-rose-500' : 'bg-emerald-500'}`}
                  style={{ width: `${m.unlimited ? 12 : m.pct}%` }}
                />
              </div>
            </div>
          ))
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="rounded-lg border border-orange-200/70 bg-white p-3 text-xs space-y-1">
          <div className="font-bold text-[#1D2B4F] flex items-center gap-1.5">
            {!site.exists ? (
              <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
            ) : published ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
            )}
            {!site.exists ? 'No website yet' : `Website ${published ? 'live' : 'not published'}`}
          </div>
          <div className="text-gray-500 truncate">{site.public_path || site.slug || 'no public URL yet'}</div>
          <div className="text-gray-500 truncate">Theme: {themeText}</div>
          <div className="text-gray-500 truncate">
            Domain: {site.custom_domain || 'none'}
            {site.domain_status && site.domain_status !== 'none' ? ` · ${site.domain_status}` : ''}
          </div>
        </div>
        <div className="rounded-lg border border-orange-200/70 bg-white p-3 text-xs space-y-1">
          <div className="font-bold text-[#1D2B4F]">Quick actions</div>
          {[
            ['features', 'Assign modules & access'],
            ['billing', 'Plan, price & invoices'],
            ['users', 'Staff & seats'],
            ['website', 'Theme & AI builder'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onJump?.(id)}
              className="block w-full text-left text-[11px] font-semibold text-[#B45309] hover:underline"
            >
              {label} →
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
