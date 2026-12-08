import React, { useEffect, useState } from 'react';
import { Check, EyeOff, Loader2, Plus, Star, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { SkeletonList } from './ui/Loading';

const INP =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-400';

const EMPTY = { name: '', role: '', rating: 5, message: '' };

function Stars({ value = 5, onPick }) {
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={onPick ? () => onPick(n) : undefined}
          className={onPick ? 'cursor-pointer' : 'cursor-default'}
          aria-label={`${n} star`}
        >
          <Star
            className="w-4 h-4"
            style={{ color: '#f59e0b', fill: n <= value ? '#f59e0b' : 'transparent', stroke: '#f59e0b' }}
          />
        </button>
      ))}
    </div>
  );
}

export default function WebsiteReviewsManager() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState({ reviews: [], counts: {}, review_label: '' });
  const [label, setLabel] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);

  async function load() {
    try {
      const res = await apiFetch('/website/me/reviews');
      setData(res || { reviews: [], counts: {} });
      setLabel(res?.review_label || '');
    } catch (err) {
      toast.error(err.message || 'Could not load reviews');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function saveLabel() {
    if ((label || '') === (data.review_label || '')) return;
    try {
      await apiFetch('/website/me/site-content', {
        method: 'PUT',
        body: JSON.stringify({ review_label: label }),
      });
      toast.success('Review section heading updated');
      setData((prev) => ({ ...prev, review_label: label }));
    } catch (err) {
      toast.error(err.message || 'Could not save heading');
    }
  }

  async function patch(id, body, message) {
    setBusy(true);
    try {
      await apiFetch(`/website/me/reviews/${id}`, { method: 'PUT', body: JSON.stringify(body) });
      if (message) toast.success(message);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not update review');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id) {
    setBusy(true);
    try {
      await apiFetch(`/website/me/reviews/${id}`, { method: 'DELETE' });
      toast.success('Review deleted');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not delete review');
    } finally {
      setBusy(false);
    }
  }

  async function addReview(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.message.trim()) {
      toast.error('Name and review text are required');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/website/me/reviews', { method: 'POST', body: JSON.stringify(form) });
      toast.success('Review published');
      setForm(EMPTY);
      setAdding(false);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not add review');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <SkeletonList rows={4} className="p-2" />;

  const reviews = Array.isArray(data.reviews) ? data.reviews : [];
  const counts = data.counts || {};

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-slate-600">Section heading label</span>
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={saveLabel}
          placeholder="Parents & Students / Patients / Clients / Members"
          className={`${INP} flex-1 min-w-[220px]`}
        />
        <span className="text-[10px] text-slate-500">Customers see “What {label || 'Customers'} say”</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
          <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-700">Total {counts.total || 0}</span>
          <span className="px-2 py-1 rounded-full bg-amber-100 text-amber-800">Pending {counts.pending || 0}</span>
          <span className="px-2 py-1 rounded-full bg-emerald-100 text-emerald-800">Live {counts.approved || 0}</span>
          <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-500">Hidden {counts.hidden || 0}</span>
        </div>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-[11px] font-bold hover:bg-slate-800"
        >
          {adding ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {adding ? 'Close' : 'Add review'}
        </button>
      </div>

      {adding && (
        <form onSubmit={addReview} className="rounded-xl border border-slate-200 bg-white p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Customer name *" className={INP} />
          <input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="Role (Parent / Patient / Client…)" className={INP} />
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-600">Rating</span>
            <Stars value={form.rating} onPick={(n) => setForm({ ...form, rating: n })} />
          </div>
          <textarea
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
            placeholder="Review text *"
            rows={3}
            className={`${INP} sm:col-span-2`}
          />
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-60">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Publish review
            </button>
          </div>
        </form>
      )}

      {reviews.length === 0 ? (
        <p className="text-xs text-slate-500 p-3 border border-dashed border-slate-200 rounded-xl">
          No reviews yet. Add the feedback your team has collected — approved reviews appear live on your website.
        </p>
      ) : (
        <div className="space-y-2">
          {reviews.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900 truncate">{r.name}</span>
                    {r.role && <span className="text-[10px] text-slate-500 truncate">{r.role}</span>}
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide ${
                        r.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-700'
                          : r.status === 'hidden'
                            ? 'bg-slate-200 text-slate-600'
                            : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {r.status}
                    </span>
                    {r.is_featured && <span className="text-[9px] font-black text-brand-700">★ Featured</span>}
                  </div>
                  <div className="mt-1"><Stars value={Number(r.rating) || 5} /></div>
                  <p className="mt-1.5 text-[11px] text-slate-600 leading-relaxed">{r.message}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {r.status !== 'approved' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => patch(r.id, { status: 'approved' }, 'Review approved & published')}
                      title="Approve"
                      className="p-1.5 rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {r.status !== 'hidden' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => patch(r.id, { status: 'hidden' }, 'Review hidden')}
                      title="Hide"
                      className="p-1.5 rounded-md bg-slate-100 text-slate-600 hover:bg-slate-200 disabled:opacity-60"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => patch(r.id, { is_featured: !r.is_featured }, r.is_featured ? 'Removed from featured' : 'Marked as featured')}
                    title="Feature"
                    className={`p-1.5 rounded-md disabled:opacity-60 ${r.is_featured ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    <Star className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => remove(r.id)}
                    title="Delete"
                    className="p-1.5 rounded-md bg-rose-50 text-rose-600 hover:bg-rose-100 disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
