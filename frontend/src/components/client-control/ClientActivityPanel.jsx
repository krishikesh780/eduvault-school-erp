import React, { useEffect, useMemo, useState } from 'react';
import { Activity, AlertCircle, Loader2, RefreshCw, Search } from 'lucide-react';
import { apiFetch } from '../../api/client';

const AREA_TONE = {
  billing: 'bg-emerald-50 text-emerald-700',
  access: 'bg-indigo-50 text-indigo-700',
  module: 'bg-sky-50 text-sky-700',
  website: 'bg-amber-50 text-amber-700',
  domain: 'bg-amber-50 text-amber-700',
  auth: 'bg-slate-100 text-slate-600',
};

function areaOf(action) {
  const key = String(action || '').split(/[._]/)[0].toLowerCase();
  return AREA_TONE[key] ? key : 'other';
}

function humanAction(action) {
  return String(action || 'event')
    .replace(/[._]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function whenLabel(value) {
  if (!value) return '—';
  const date = new Date(String(value).replace(' ', 'T').replace(/([+-]\d{2}:\d{2})?$/, (m) => m || 'Z'));
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 19);
  return date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function metaSummary(meta) {
  if (!meta) return '';
  let parsed = meta;
  if (typeof meta === 'string') {
    try {
      parsed = JSON.parse(meta);
    } catch {
      return String(meta).slice(0, 80);
    }
  }
  if (Array.isArray(parsed)) return parsed.slice(0, 4).join(', ');
  if (typeof parsed !== 'object') return String(parsed).slice(0, 80);
  return Object.entries(parsed)
    .slice(0, 4)
    .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(' / ') : typeof value === 'object' && value ? JSON.stringify(value) : value}`)
    .join(' · ')
    .slice(0, 140);
}

/** Clients → Activity: the AuditLog timeline for one tenant. */
export default function ClientActivityPanel({ schoolId }) {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const load = () => {
    if (!schoolId) return;
    setBusy(true);
    apiFetch(`/admin/clients/${schoolId}/activity?page=${page}&page_size=30`)
      .then((res) => {
        setData(res);
        setError('');
      })
      .catch((e) => setError(e?.message || 'Could not load activity.'))
      .finally(() => setBusy(false));
  };

  useEffect(load, [schoolId, page]);

  const items = data?.items || [];
  const pages = Math.max(1, Math.ceil((data?.total || 0) / (data?.page_size || 30)));

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((row) =>
      [row.action, row.target, row.ip, row.meta]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)),
    );
  }, [items, query]);

  if (error) {
    return (
      <div className="flex items-start gap-2 text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-3">
        <AlertCircle className="w-4 h-4 shrink-0" /> {error}
      </div>
    );
  }
  if (!data && busy) {
    return (
      <div className="flex items-center gap-2 text-xs text-gray-500 py-8 justify-center">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading activity…
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-1.5">
          <Activity className="w-4 h-4" /> Activity &amp; audit trail
        </h4>
        <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
          <span>{data?.total || 0} events · page {page}/{pages}</span>
          <button
            type="button"
            onClick={load}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg border border-orange-200 px-2 py-1 font-semibold text-[#1D2B4F] disabled:opacity-50"
            title="Refresh"
          >
            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
          </button>
        </div>
      </div>

      <label className="flex items-center gap-1.5 rounded-lg border border-orange-200 bg-white px-2 py-1">
        <Search className="w-3.5 h-3.5 text-gray-400" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter this page — action, target, IP, metadata…"
          className="w-full bg-transparent text-[11px] outline-none"
        />
      </label>

      {items.length === 0 ? (
        <div className="text-xs text-gray-500 py-6 text-center">No audit events for this client yet.</div>
      ) : visible.length === 0 ? (
        <div className="text-xs text-gray-500 py-6 text-center">Nothing on this page matches “{query}”.</div>
      ) : (
        <div className="divide-y divide-orange-100 rounded-lg border border-orange-200/70 bg-white overflow-hidden">
          {visible.map((row) => {
            const summary = metaSummary(row.meta);
            return (
              <div key={row.id} className="px-3 py-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${AREA_TONE[areaOf(row.action)] || 'bg-orange-50 text-[#B45309]'}`}>
                    {areaOf(row.action)}
                  </span>
                  <span className="font-semibold text-[#1D2B4F]">{humanAction(row.action)}</span>
                  {row.target && <span className="text-gray-500 truncate">{row.target}</span>}
                  <span className="ml-auto text-gray-400">{whenLabel(row.created_at)}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-gray-400">
                  {row.actor_user_id && <span>actor #{row.actor_user_id}</span>}
                  {row.ip && <span className="font-mono">{row.ip}</span>}
                  <span className="font-mono text-gray-300">{row.action}</span>
                  {summary && <span className="text-gray-500">· {summary}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            disabled={page <= 1 || busy}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-2 py-1 rounded border border-orange-200 text-[11px] font-semibold disabled:opacity-40"
          >
            Prev
          </button>
          <button
            type="button"
            disabled={page >= pages || busy}
            onClick={() => setPage((p) => Math.min(pages, p + 1))}
            className="px-2 py-1 rounded border border-orange-200 text-[11px] font-semibold disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
