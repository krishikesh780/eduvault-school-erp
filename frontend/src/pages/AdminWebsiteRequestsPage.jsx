import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Hash,
  Inbox,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';

/**
 * Platform queue for client design requests.
 *
 * The client says "I want #37, #3 or #10"; one click here builds their site with
 * an approved design, and a second publishes it and emails the link. Every
 * action is audited server-side — this page only decides *which* design to use.
 */

const STATUS_META = {
  submitted: { label: 'Submitted', tone: 'bg-sky-50 text-sky-700 border-sky-200' },
  in_review: { label: 'In review', tone: 'bg-amber-50 text-amber-700 border-amber-200' },
  building: { label: 'Building', tone: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  delivered: { label: 'Delivered', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  declined: { label: 'Declined', tone: 'bg-rose-50 text-rose-700 border-rose-200' },
  cancelled: { label: 'Cancelled', tone: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const FILTERS = [
  { id: '', label: 'All' },
  { id: 'submitted', label: 'New' },
  { id: 'in_review', label: 'In review' },
  { id: 'building', label: 'Building' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'declined', label: 'Declined' },
];

const RANK_LABEL = ['1st choice', '2nd choice', '3rd choice'];

function ageLabel(iso) {
  if (!iso) return '';
  const stamp = /Z$|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`;
  const ms = Date.now() - new Date(stamp).getTime();
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return 'just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days}d ago`;
}

function DesignChip({ design, approved, busy, onBuild }) {
  return (
    <button
      type="button"
      onClick={() => onBuild(design.key)}
      disabled={busy || !design.is_active}
      title={design.is_active ? `Build with ${design.label}` : 'This design is no longer active'}
      className={`group relative overflow-hidden rounded-lg border text-left transition disabled:opacity-50 ${
        approved ? 'border-emerald-500 ring-1 ring-emerald-500/30' : 'border-slate-200 hover:border-slate-400'
      }`}
    >
      <div className="relative h-16 w-28 overflow-hidden bg-slate-100">
        {design.image ? (
          <img src={resolveMediaUrl(design.image)} alt={design.label} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div
            className="h-full w-full"
            style={{ background: `linear-gradient(135deg, ${design.swatch || '#334155'}, ${design.accent || '#94a3b8'})` }}
          />
        )}
        <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded bg-slate-900/85 px-1 py-0.5 text-[9px] font-black text-white">
          <Hash className="h-2 w-2" />
          {design.theme_no || '—'}
        </span>
        {approved && (
          <span className="absolute right-1 top-1 rounded bg-emerald-600 px-1 py-0.5 text-[8px] font-black uppercase text-white">
            chosen
          </span>
        )}
      </div>
      <div className="px-1.5 py-1">
        <p className="truncate text-[10px] font-bold text-slate-800">{design.label}</p>
        <p className="text-[9px] font-bold uppercase text-slate-400">{RANK_LABEL[design.rank - 1]}</p>
      </div>
    </button>
  );
}

export default function AdminWebsiteRequestsPage() {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({ counts: {}, open: 0 });
  const [status, setStatus] = useState('submitted');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [busyId, setBusyId] = useState(0);
  const [noteFor, setNoteFor] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [declineFor, setDeclineFor] = useState(null);
  const [declineText, setDeclineText] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (status) qs.set('status', status);
      if (term) qs.set('q', term);
      qs.set('per_page', '50');
      const [list, sum] = await Promise.all([
        apiFetch(`/website/admin/requests?${qs.toString()}`),
        apiFetch('/website/admin/requests/summary').catch(() => null),
      ]);
      setItems(list?.items || []);
      if (sum) setSummary(sum);
    } catch (err) {
      toast.error(err.message || 'Could not load requests.');
    } finally {
      setLoading(false);
    }
  }, [status, term]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const id = setTimeout(() => setTerm(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);

  const counts = summary?.counts || {};
  const openCount = Number(summary?.open || 0);

  const filterCounts = useMemo(
    () => ({
      '': Object.values(counts).reduce((a, b) => a + Number(b || 0), 0),
      submitted: counts.submitted || 0,
      in_review: counts.in_review || 0,
      building: counts.building || 0,
      delivered: counts.delivered || 0,
      declined: counts.declined || 0,
    }),
    [counts],
  );

  async function build(request, themeKey) {
    setBusyId(request.id);
    try {
      const res = await apiFetch(`/website/admin/requests/${request.id}/build`, {
        method: 'POST',
        body: JSON.stringify({ theme: themeKey }),
      });
      toast.success(res?.message || 'Draft built.');
      await load();
    } catch (err) {
      toast.error(err.message || 'Build failed.');
    } finally {
      setBusyId(0);
    }
  }

  async function deliver(request, sendLink) {
    setBusyId(request.id);
    try {
      const res = await apiFetch(`/website/admin/requests/${request.id}/deliver`, {
        method: 'POST',
        body: JSON.stringify({ send_link: Boolean(sendLink) }),
      });
      toast.success(res?.message || 'Website delivered.');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not deliver the website.');
    } finally {
      setBusyId(0);
    }
  }

  async function patch(request, body, successNote) {
    setBusyId(request.id);
    try {
      await apiFetch(`/website/admin/requests/${request.id}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      toast.success(successNote);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not update the request.');
    } finally {
      setBusyId(0);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-3 p-3 sm:p-5 pb-10">
      <div className="rounded-2xl bg-gradient-to-r from-[#111C3A] via-[#1E3A8A] to-[#7C2D12] p-3 text-white shadow-lg sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="flex items-center gap-1.5 text-sm font-black tracking-tight sm:text-lg">
            <Inbox className="h-4 w-4 shrink-0 text-amber-300 sm:h-5 sm:w-5" />
            Website Requests
          </h1>
          {openCount > 0 && (
            <span className="rounded-full border border-amber-300/40 bg-amber-400/20 px-2 py-0.5 text-[10px] font-black uppercase text-amber-200">
              {openCount} waiting
            </span>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-white/60" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Client, note, domain"
                className="w-36 rounded-full border border-white/20 bg-white/10 py-1 pl-6 pr-2 text-[11px] text-white placeholder:text-white/50 outline-none focus:border-white/40 sm:w-52"
              />
            </div>
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2 py-1.5 text-[10px] font-bold hover:bg-white/20"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id || 'all'}
              type="button"
              onClick={() => setStatus(f.id)}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold transition ${
                status === f.id ? 'bg-white text-[#1E3A8A]' : 'border border-white/20 text-white/70 hover:text-white'
              }`}
            >
              {f.label}
              <span className={`rounded-full px-1 text-[9px] ${status === f.id ? 'bg-[#1E3A8A]/10' : 'bg-white/10'}`}>
                {filterCounts[f.id] || 0}
              </span>
            </button>
          ))}
        </div>
      </div>

      {loading && !items.length ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-10 text-xs font-semibold text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading requests…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Inbox className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-xs font-bold text-slate-700">
            {status === 'submitted' ? 'No new requests — the queue is clear.' : 'Nothing in this filter.'}
          </p>
          <p className="text-[11px] text-slate-500">
            Clients ask for designs from their dashboard: <span className="font-semibold">My Website → Request a design</span>.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((r) => {
            const meta = STATUS_META[r.status] || STATUS_META.submitted;
            const busy = busyId === r.id;
            const canBuild = !['delivered', 'cancelled', 'declined'].includes(r.status);
            const chosen = r.admin_theme_key || (r.designs?.[0]?.key ?? '');
            return (
              <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-black uppercase ${meta.tone}`}>
                    {meta.label}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-black text-slate-900">
                      {r.school_name || `School #${r.school_id}`}
                    </p>
                    <p className="truncate text-[10px] text-slate-500">
                      #{r.id} · {r.category} · {ageLabel(r.created_at)}
                      {r.requested_domain ? ` · wants ${r.requested_domain}` : ''}
                      {r.phone ? ` · ${r.phone}` : ''}
                    </p>
                  </div>
                  <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    <Link
                      to={`/admin/clients?client=${r.school_id}&pane=website`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3 w-3" /> Open client
                    </Link>
                    {r.status === 'submitted' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => patch(r, { status: 'in_review' }, 'Marked in review.')}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                      >
                        <Clock className="h-3 w-3" /> Mark in review
                      </button>
                    )}
                    {r.status === 'building' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => deliver(r, true)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                          Deliver &amp; notify
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => deliver(r, false)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2 py-1.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Publish only
                        </button>
                      </>
                    )}
                    {canBuild && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => build(r, chosen)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1.5 text-[10px] font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                        {r.status === 'building' ? 'Rebuild' : 'Build'} with #{(r.designs || []).find((d) => d.key === chosen)?.theme_no || '—'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setNoteFor(r);
                        setNoteText(r.admin_note || '');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Note
                    </button>
                    {r.status !== 'declined' && r.status !== 'delivered' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setDeclineFor(r);
                          setDeclineText('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1.5 text-[10px] font-bold text-rose-600 hover:bg-rose-50"
                      >
                        <AlertTriangle className="h-3 w-3" /> Decline
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-start gap-1.5">
                  {(r.designs || []).length ? (
                    (r.designs || []).map((d) => (
                      <DesignChip
                        key={`${r.id}-${d.rank}-${d.key}`}
                        design={d}
                        approved={d.key === chosen}
                        busy={busy}
                        onBuild={(key) => build(r, key)}
                      />
                    ))
                  ) : (
                    <p className="rounded-lg bg-slate-50 px-2 py-1 text-[10px] text-slate-500">
                      No design recorded on this request.
                    </p>
                  )}
                  <div className="min-w-[12rem] flex-1 space-y-1">
                    {r.note && (
                      <p className="rounded-lg bg-slate-50 p-2 text-[10px] text-slate-600">
                        <span className="font-bold">Client brief: </span>
                        {r.note}
                      </p>
                    )}
                    {r.admin_note && (
                      <p className="rounded-lg bg-indigo-50 p-2 text-[10px] text-indigo-800">
                        <span className="font-bold">Your note: </span>
                        {r.admin_note}
                      </p>
                    )}
                    {r.delivered_at && (
                      <p className="flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                        <Trophy className="h-3 w-3" /> Delivered {ageLabel(r.delivered_at)}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Admin note dialog — a short brief is often faster than a phone call. */}
      {noteFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-3 shadow-xl">
            <p className="text-[12px] font-black text-slate-900">
              Note for {noteFor.school_name || `School #${noteFor.school_id}`}
            </p>
            <p className="text-[10px] text-slate-500">The client sees this on their request card.</p>
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              rows={4}
              placeholder="e.g. We started with #37 but your logo green suits #3 better — say the word."
              className="mt-2 w-full rounded-lg border border-slate-200 p-2 text-[11px] outline-none focus:border-slate-500"
            />
            <div className="mt-2 flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setNoteFor(null)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = noteFor;
                  setNoteFor(null);
                  await patch(target, { admin_note: noteText }, 'Note saved.');
                }}
                className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[10px] font-bold text-white"
              >
                Save note
              </button>
            </div>
          </div>
        </div>
      )}

      {declineFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-3 shadow-xl">
            <p className="text-[12px] font-black text-slate-900">Decline this request?</p>
            <p className="text-[10px] text-slate-500">
              The client needs a reason — say what you can do instead (a different design, a later date).
            </p>
            <textarea
              value={declineText}
              onChange={(e) => setDeclineText(e.target.value)}
              rows={3}
              placeholder="e.g. #37 is retired; we can build #3 today."
              className="mt-2 w-full rounded-lg border border-slate-200 p-2 text-[11px] outline-none focus:border-slate-500"
            />
            <div className="mt-2 flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setDeclineFor(null)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!declineText.trim()}
                onClick={async () => {
                  const target = declineFor;
                  setDeclineFor(null);
                  await patch(
                    target,
                    { status: 'declined', admin_note: declineText },
                    'Request declined with a note.',
                  );
                }}
                className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-50"
              >
                Decline
              </button>
            </div>
          </div>
        </div>
      )}

      <p className="flex items-center gap-1 text-[10px] text-slate-400">
        <ArrowRight className="h-3 w-3" /> Build writes a draft in the chosen design; Deliver publishes it and emails the
        client their live link.
      </p>
    </div>
  );
}
