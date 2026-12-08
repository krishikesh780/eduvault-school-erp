import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Hash,
  Loader2,
  Search,
  Send,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCatalog } from '../lib/catalog';

/**
 * "Request a design" — the client names the designs they want by number.
 *
 * Why numbers and not a single theme pick: a client says "I want theme #37, or
 * #3, or #10". We record all three, ranked, so the platform team can build the
 * top pick without another round-trip and still fall back to an alternate.
 *
 * One open request per tenant: submitting again while the team is working
 * updates the existing ask (the API says `updated: true`), so the queue never
 * fills with duplicates from the same client.
 */

const MAX_PICKS = 3;
const RANK_LABEL = ['1st choice', '2nd choice', '3rd choice'];
const STATUS_META = {
  submitted: { label: 'Submitted', tone: 'bg-sky-50 text-sky-700 border-sky-200', step: 1 },
  in_review: { label: 'In review', tone: 'bg-amber-50 text-amber-700 border-amber-200', step: 2 },
  building: { label: 'Building', tone: 'bg-indigo-50 text-indigo-700 border-indigo-200', step: 3 },
  delivered: { label: 'Live', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200', step: 4 },
  declined: { label: 'Needs a chat', tone: 'bg-rose-50 text-rose-700 border-rose-200', step: 0 },
  cancelled: { label: 'Cancelled', tone: 'bg-slate-100 text-slate-600 border-slate-200', step: 0 },
};
const TIMELINE = ['submitted', 'in_review', 'building', 'delivered'];

function designNo(t) {
  return Number(t?.theme_no) || 0;
}

/** Short chip label for the step-2 scope toggle ("Schools only" / "All designs"). */
function pickCategoryLabel(catalog, key) {
  const row = (catalog || []).find((c) => String(c.key) === String(key));
  return row?.label ? `${row.label} only` : 'My industry';
}

function DesignCard({ design, picked, rank, onToggle, disabled }) {
  const no = designNo(design);
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      className={`group relative overflow-hidden rounded-xl border text-left transition disabled:opacity-60 ${
        picked ? 'border-slate-900 ring-2 ring-slate-900/15' : 'border-slate-200 hover:border-slate-400'
      }`}
    >
      <div className="relative h-24 w-full overflow-hidden bg-slate-100">
        {design.image ? (
          <img
            src={resolveMediaUrl(design.image)}
            alt={design.label}
            loading="lazy"
            className="h-full w-full object-cover transition group-hover:scale-[1.03]"
          />
        ) : (
          <div
            className="h-full w-full"
            style={{ background: `linear-gradient(135deg, ${design.swatch || '#0f5132'}, ${design.accent || '#facc15'})` }}
          />
        )}
        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-md bg-slate-900/85 px-1.5 py-0.5 text-[10px] font-black text-white">
          <Hash className="h-2.5 w-2.5" />
          {no || '—'}
        </span>
        {picked && (
          <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-black text-white">
            <Check className="h-2.5 w-2.5" /> {RANK_LABEL[picked - 1]}
          </span>
        )}
      </div>
      <div className="p-2">
        <p className="truncate text-[11px] font-bold text-slate-900">{design.label}</p>
        <p className="truncate text-[10px] text-slate-500">{design.tag || design.desc || design.category}</p>
      </div>
    </button>
  );
}

function StatusCard({ request, onCancel, cancelling }) {
  const meta = STATUS_META[request.status] || STATUS_META.submitted;
  const delivered = request.status === 'delivered';
  const declined = request.status === 'declined';
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-black uppercase ${meta.tone}`}>
            {delivered ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
            {meta.label}
          </span>
          <p className="text-[11px] font-semibold text-slate-600">
            Request #{request.id} · {new Date(request.created_at).toLocaleDateString()}
          </p>
          <span className="ml-auto text-[10px] text-slate-400">
            {(request.designs || []).length} design{(request.designs || []).length === 1 ? '' : 's'} requested
          </span>
        </div>

        {!declined && (
          <div className="mt-3 flex items-center gap-1">
            {TIMELINE.map((step, i) => {
              const done = meta.step > i + 1 || (meta.step === i + 1 && step === 'delivered');
              const active = meta.step === i + 1;
              return (
                <React.Fragment key={step}>
                  <div className="flex flex-1 flex-col items-center gap-1">
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full border text-[9px] font-black ${
                        done || active
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 bg-white text-slate-400'
                      }`}
                    >
                      {done ? <Check className="h-3 w-3" /> : i + 1}
                    </span>
                    <span className={`text-[9px] font-bold ${active ? 'text-slate-900' : 'text-slate-400'}`}>
                      {STATUS_META[step].label}
                    </span>
                  </div>
                  {i < TIMELINE.length - 1 && (
                    <div className={`mb-4 h-0.5 flex-1 ${meta.step > i + 1 ? 'bg-emerald-500' : 'bg-slate-200'}`} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {declined && (
          <p className="mt-2 rounded-lg bg-rose-50 p-2 text-[11px] text-rose-800">
            The team could not take this one up as asked.
            {request.admin_note ? ` Note: ${request.admin_note}` : ''}
          </p>
        )}

        <div className="mt-3 space-y-1.5">
          {(request.designs || []).map((d) => (
            <div key={`${d.rank}-${d.key}`} className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-2 py-1.5">
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-slate-900 px-1 text-[10px] font-black text-white">
                #{d.theme_no || '—'}
              </span>
              <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-slate-800">{d.label}</span>
              <span className="shrink-0 text-[9px] font-bold uppercase text-slate-400">{RANK_LABEL[d.rank - 1]}</span>
              {d.rank === 1 && (
                <span className="shrink-0 rounded bg-emerald-50 px-1 py-0.5 text-[9px] font-black text-emerald-700">
                  Approved pick
                </span>
              )}
            </div>
          ))}
        </div>

        {request.note && (
          <p className="mt-2 rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">
            <span className="font-bold">Your brief: </span>
            {request.note}
          </p>
        )}
        {request.admin_note && !declined && (
          <p className="mt-2 rounded-lg bg-indigo-50 p-2 text-[11px] text-indigo-800">
            <span className="font-bold">From the team: </span>
            {request.admin_note}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {delivered && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[10px] font-bold text-white">
              <Sparkles className="h-3 w-3" /> Built for you by the design team — it is live now
            </span>
          )}
          {request.status === 'submitted' && (
            <button
              type="button"
              onClick={onCancel}
              disabled={cancelling}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60"
            >
              {cancelling ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
              Withdraw request
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function WebsiteRequestWizard() {
  const { school } = useAuth();
  const { items: catalog } = useCatalog();

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [samples, setSamples] = useState([]);
  const [history, setHistory] = useState([]);
  const [active, setActive] = useState(null);

  const [step, setStep] = useState(1);
  const [category, setCategory] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [picks, setPicks] = useState([]); // ordered theme_keys
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [phone, setPhone] = useState('');
  const [domain, setDomain] = useState('');

  // Categories that actually have designs, so step 1 never shows a dead end.
  const themes = useMemo(
    () => (samples || []).filter((t) => t && t.id && !['emerald', 'crimson', 'royal', 'indigo'].includes(String(t.id))),
    [samples],
  );
  const designCategories = useMemo(() => {
    const seen = new Set(themes.map((t) => String(t.category || 'school')));
    return catalog.filter((c) => seen.has(String(c.key)));
  }, [themes, catalog]);

  const byKey = useMemo(() => Object.fromEntries(themes.map((t) => [String(t.id), t])), [themes]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pool = showAll
      ? themes
      : themes.filter((t) => (category ? String(t.category || 'school') === category : true));
    if (!q) return pool;
    return pool.filter((t) =>
      `${t.label || ''} ${t.tag || ''} ${t.desc || ''} ${designNo(t)}`.toLowerCase().includes(q),
    );
  }, [themes, category, query, showAll]);

  const pickedDesigns = useMemo(() => picks.map((k) => byKey[k]).filter(Boolean), [picks, byKey]);

  async function loadAll() {
    try {
      const data = await apiFetch('/website/requests/mine');
      setActive(data?.active || null);
      setHistory(data?.requests || []);
      if (data?.active) {
        setPicks((data.active.theme_keys || []).slice(0, MAX_PICKS));
        setCategory(data.active.category || '');
        setNote(data.active.note || '');
        setPhone(data.active.phone || '');
        setDomain(data.active.requested_domain || '');
      }
    } catch (err) {
      toast.error(err.message || 'Could not load your requests.');
    }
  }

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await apiFetch('/public/website-samples');
        if (alive) setSamples(data?.samples || data?.themes || []);
      } catch {
        /* the picker can still work from an empty list */
      }
      if (alive) {
        const fallback = String(school?.business_category || school?.category || 'school').toLowerCase();
        setCategory((prev) => prev || fallback);
        await loadAll();
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function togglePick(key) {
    setPicks((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= MAX_PICKS) {
        toast.message(`Up to ${MAX_PICKS} designs — remove one first.`);
        return prev;
      }
      return [...prev, key];
    });
  }

  async function submit() {
    if (!pickedDesigns.length) {
      toast.error('Pick at least one design.');
      setStep(2);
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/website/requests', {
        method: 'POST',
        body: JSON.stringify({
          category,
          theme_refs: picks.map((k) => `#${designNo(byKey[k])}`),
          note,
          phone,
          requested_domain: domain,
        }),
      });
      toast.success(res?.message || 'Design request sent.');
      await loadAll();
      setStep(1);
    } catch (err) {
      toast.error(err.message || 'Could not send the request.');
    } finally {
      setBusy(false);
    }
  }

  async function cancelActive() {
    if (!active) return;
    setCancelling(true);
    try {
      await apiFetch(`/website/requests/${active.id}`, { method: 'DELETE' });
      toast.success('Request withdrawn.');
      setActive(null);
      setPicks([]);
      setNote('');
      await loadAll();
    } catch (err) {
      toast.error(err.message || 'Could not withdraw the request.');
    } finally {
      setCancelling(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-xs font-semibold text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading your designs…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {active ? (
        <>
          <StatusCard request={active} onCancel={cancelActive} cancelling={cancelling} />
          <button
            type="button"
            onClick={() => {
              setActive(null);
              setStep(1);
            }}
            className="w-full rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2 text-[11px] font-bold text-slate-600 hover:border-slate-500 hover:text-slate-900"
          >
            Change my preferences
          </button>
        </>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white">
          {/* Step rail */}
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2.5">
            {['Category', 'Designs', 'Brief'].map((label, i) => {
              const n = i + 1;
              const done = step > n;
              return (
                <React.Fragment key={label}>
                  <button
                    type="button"
                    onClick={() => (n < step || (n === 3 && picks.length) ? setStep(n) : null)}
                    className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${
                      step === n ? 'text-slate-900' : done ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-black ${
                        step === n
                          ? 'bg-slate-900 text-white'
                          : done
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {done ? <Check className="h-2.5 w-2.5" /> : n}
                    </span>
                    {label}
                  </button>
                  {i < 2 && <div className="h-px flex-1 bg-slate-200" />}
                </React.Fragment>
              );
            })}
          </div>

          {step === 1 && (
            <div className="space-y-3 p-3">
              <div>
                <p className="text-[11px] font-bold text-slate-900">What kind of website is this?</p>
                <p className="text-[10px] text-slate-500">
                  We pick designs that suit it, so the reference numbers you quote stay relevant.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {(designCategories.length ? designCategories : catalog.slice(0, 8)).map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setCategory(c.key)}
                    className={`rounded-lg border px-2 py-2 text-[11px] font-bold transition ${
                      category === c.key
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <span className="mr-1">{c.emoji}</span>
                    {c.label}
                  </button>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                >
                  See designs <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[11px] font-bold text-slate-900">
                  Pick up to {MAX_PICKS} designs, in order of preference
                </p>
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                  {picks.length}/{MAX_PICKS}
                </span>
                <div className="flex items-center rounded-full bg-slate-100 p-0.5">
                  {[
                    { id: false, label: pickCategoryLabel(catalog, category) },
                    { id: true, label: 'All designs' },
                  ].map((opt) => (
                    <button
                      key={String(opt.id)}
                      type="button"
                      onClick={() => setShowAll(opt.id)}
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold transition ${
                        showAll === opt.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="relative ml-auto">
                  <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-slate-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Design # or name"
                    className="w-40 rounded-lg border border-slate-200 py-1 pl-6 pr-2 text-[11px] outline-none focus:border-slate-500"
                  />
                </div>
              </div>

              {pickedDesigns.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-50 p-2">
                  <Trophy className="h-3 w-3 text-amber-500" />
                  {pickedDesigns.map((d, i) => (
                    <span
                      key={d.id}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-900/15 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-800"
                    >
                      <span className="text-slate-400">{RANK_LABEL[i]}:</span> #{designNo(d)} {d.label}
                      <button type="button" onClick={() => togglePick(d.id)} aria-label={`Remove ${d.label}`}>
                        <X className="h-2.5 w-2.5 text-slate-400 hover:text-rose-600" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {visible.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-[11px] text-slate-500">
                  No designs match. Try another category or clear the search.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {visible.map((t) => (
                    <DesignCard
                      key={t.id}
                      design={t}
                      picked={picks.indexOf(t.id) + 1}
                      onToggle={() => togglePick(t.id)}
                      disabled={busy}
                    />
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-600"
                >
                  <ArrowLeft className="h-3 w-3" /> Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  disabled={!picks.length}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                >
                  Next <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3 p-3">
              <div>
                <p className="text-[11px] font-bold text-slate-900">Anything we should know?</p>
                <p className="text-[10px] text-slate-500">
                  Colours, a section you need, a competitor site you like — optional.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Your brief</span>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={3}
                    placeholder="e.g. Keep the green from our logo, add a fees page"
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-[11px] outline-none focus:border-slate-500"
                  />
                </label>
                <div className="space-y-2">
                  <label className="block">
                    <span className="text-[10px] font-bold uppercase text-slate-500">Phone (for the team)</span>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 …"
                      className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-[11px] outline-none focus:border-slate-500"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-bold uppercase text-slate-500">Domain you want</span>
                    <input
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      placeholder="myschool.com"
                      className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-[11px] outline-none focus:border-slate-500"
                    />
                  </label>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-2 text-[10px] text-slate-600">
                <span className="font-bold">Sending: </span>
                {pickedDesigns.map((d, i) => (
                  <span key={d.id}>
                    {i > 0 ? ', ' : ''}
                    {RANK_LABEL[i]} #{designNo(d)} {d.label}
                  </span>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-600"
                >
                  <ArrowLeft className="h-3 w-3" /> Back
                </button>
                <button
                  type="button"
                  onClick={submit}
                  disabled={busy || !picks.length}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                  Send request
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {history.filter((r) => !r.is_open && r.status !== 'cancelled').length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="mb-2 text-[10px] font-black uppercase tracking-wide text-slate-500">Earlier requests</p>
          <div className="space-y-1">
            {history
              .filter((r) => !r.is_open && r.status !== 'cancelled')
              .map((r) => {
                const meta = STATUS_META[r.status] || STATUS_META.submitted;
                return (
                  <div key={r.id} className="flex items-center gap-2 rounded-lg border border-slate-100 px-2 py-1.5">
                    <span className={`rounded-full border px-1.5 py-0.5 text-[9px] font-black uppercase ${meta.tone}`}>
                      {meta.label}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-slate-600">
                      {(r.designs || []).map((d) => `#${d.theme_no || '—'}`).join(' · ')}
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {new Date(r.created_at).toLocaleDateString()}
                    </span>
                    {r.status === 'delivered' && (
                      <a
                        href="/website-setup"
                        className="shrink-0 text-[10px] font-bold text-emerald-700 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}
