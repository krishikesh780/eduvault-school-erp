import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, Edit3, ImagePlus, Pin, Trash2, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { noticeCopy, resolveNoticeMeta } from '../lib/noticeCopy';

const emptyNotice = (types) => ({
  title: '', category: types?.[0] || 'General', body: '', is_public: true,
  event_date: '', image_url: '', is_pinned: false,
});

/**
 * Full read / create / update / delete control of the public website notice board.
 * Notice types, wording and placeholders follow the client's business category
 * (Super Admin can override both per category and per client).
 */
export default function NoticesManager({ onCountChange = null, className = '', catalogRow = null }) {
  const { school } = useAuth();
  const category = school?.business_category || 'school';
  const [notices, setNotices] = useState([]);
  const [meta, setMeta] = useState(null);
  const [site, setSite] = useState(null);
  const [noticeForm, setNoticeForm] = useState(() => emptyNotice(noticeCopy(category).types));
  const [editingNotice, setEditingNotice] = useState(null);
  const [noticeBusy, setNoticeBusy] = useState('');
  const [saving, setSaving] = useState(false);
  const noticeImageRef = useRef(null);

  const resolved = useMemo(
    () => resolveNoticeMeta({ category, catalogRow, controls: site?.theme_controls }),
    [category, catalogRow, site],
  );
  const types = useMemo(() => {
    if (Array.isArray(meta?.types) && meta.types.length) return meta.types;
    return resolved.types;
  }, [meta, resolved.types]);
  const copy = useMemo(
    () => ({ ...resolved, ...(meta?.copy || {}) }),
    [resolved, meta],
  );
  const options = useMemo(() => {
    const list = [...types];
    // Keep an older notice's type selectable instead of silently re-labelling it.
    if (noticeForm.category && !list.includes(noticeForm.category)) list.push(noticeForm.category);
    return list;
  }, [types, noticeForm.category]);

  const loadNotices = useCallback(async () => {
    try {
      const res = await apiFetch('/notices');
      const items = res.items || [];
      setNotices(items);
      setMeta(res.meta || null);
      onCountChange?.(items.length);
    } catch (err) {
      toast.error(err.message || 'Failed to load notices');
    }
  }, [onCountChange]);

  useEffect(() => { loadNotices(); }, [loadNotices]);

  // Per-client type override (Super Admin → Theme Controls → Notice types).
  useEffect(() => {
    let alive = true;
    apiFetch('/website/me')
      .then((res) => alive && setSite(res))
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!noticeForm.title.trim()) return;
    setSaving(true);
    try {
      if (editingNotice) {
        await apiFetch(`/notices/${editingNotice}`, { method: 'PUT', body: JSON.stringify(noticeForm) });
        toast.success('Notice updated on the live website');
      } else {
        await apiFetch('/notices', { method: 'POST', body: JSON.stringify(noticeForm) });
        toast.success('Notice published (auto-synced to live school website!)');
      }
      setNoticeForm(emptyNotice(types));
      setEditingNotice(null);
      loadNotices();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function uploadNoticeImage(file) {
    if (!file) return;
    setNoticeBusy('image');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/media/website-image', { method: 'POST', body: fd });
      setNoticeForm((f) => ({ ...f, image_url: res.url }));
      toast.success('Image attached');
    } catch (err) {
      toast.error(err.message || 'Upload failed');
    } finally {
      setNoticeBusy('');
      if (noticeImageRef.current) noticeImageRef.current.value = '';
    }
  }

  function startEditNotice(n) {
    setEditingNotice(n.id);
    setNoticeForm({
      title: n.title || '',
      category: n.category || 'General',
      body: n.body || '',
      is_public: n.is_public !== false,
      event_date: n.event_date || '',
      image_url: n.image_url || '',
      is_pinned: Boolean(n.is_pinned),
    });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleDeleteNotice(id) {
    if (!window.confirm('Delete this notice from the website?')) return;
    try {
      await apiFetch(`/notices/${id}`, { method: 'DELETE' });
      toast.success('Notice deleted');
      loadNotices();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className={`grid grid-cols-1 lg:grid-cols-12 gap-5 ${className}`}>
      <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5 shadow-sm h-fit">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            {editingNotice ? 'Edit Notice' : 'Publish New Notice'}
          </h3>
          {editingNotice && (
            <button
              type="button"
              onClick={() => { setEditingNotice(null); setNoticeForm(emptyNotice(types)); }}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
            >
              Cancel edit
            </button>
          )}
        </div>
        <p className="text-xs text-slate-500">
          Publishes instantly to your website <strong>{copy.board_label}</strong> page — {copy.intro}
        </p>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Notice Title *</label>
          <input
            required
            value={noticeForm.title}
            onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })}
            placeholder={`e.g. ${noticeTitleHint(copy, types)}`}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
            <select
              value={noticeForm.category}
              onChange={(e) => setNoticeForm({ ...noticeForm, category: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            >
              {options.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Notice / Event Date</label>
            <input
              type="date"
              value={noticeForm.event_date ? noticeForm.event_date.slice(0, 10) : ''}
              onChange={(e) => setNoticeForm({ ...noticeForm, event_date: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Details</label>
          <textarea
            rows={4}
            value={noticeForm.body}
            onChange={(e) => setNoticeForm({ ...noticeForm, body: e.target.value })}
            placeholder={noticeBodyHint(category)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Notice Image</label>
          {noticeForm.image_url ? (
            <div className="relative rounded-lg overflow-hidden border border-slate-200">
              <img src={resolveMediaUrl(noticeForm.image_url)} alt="Notice" className="w-full h-24 object-cover" />
              <button
                type="button"
                onClick={() => setNoticeForm({ ...noticeForm, image_url: '' })}
                className="absolute top-1 right-1 p-1 rounded-full bg-white/90 text-slate-600 hover:text-rose-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => noticeImageRef.current?.click()}
              disabled={noticeBusy === 'image'}
              className="w-full h-24 rounded-lg border-2 border-dashed border-slate-200 text-slate-500 text-[11px] font-semibold flex flex-col items-center justify-center gap-1 hover:border-brand-400 hover:text-brand-600"
            >
              <ImagePlus className="w-5 h-5" />
              {noticeBusy === 'image' ? 'Uploading…' : 'Upload image'}
            </button>
          )}
          <input
            ref={noticeImageRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => uploadNoticeImage(e.target.files?.[0])}
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={noticeForm.is_public}
              onChange={(e) => setNoticeForm({ ...noticeForm, is_public: e.target.checked })}
              className="rounded border-slate-300"
            />
            Show on website
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={noticeForm.is_pinned}
              onChange={(e) => setNoticeForm({ ...noticeForm, is_pinned: e.target.checked })}
              className="rounded border-slate-300"
            />
            <Pin className="w-3.5 h-3.5" /> Pin to top
          </label>
        </div>

        <button
          type="submit"
          disabled={saving || Boolean(noticeBusy)}
          className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-60"
        >
          {saving ? 'Saving…' : editingNotice ? 'Update Notice' : 'Publish Notice to Website'}
        </button>
      </form>

      <div className="lg:col-span-7 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { label: 'Total notices', value: notices.length },
            { label: 'Live on website', value: notices.filter((n) => n.is_public !== false).length },
            { label: 'Pinned', value: notices.filter((n) => n.is_pinned).length },
          ].map((c) => (
            <div key={c.label} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1">
              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{c.label}</div>
              <div className="text-sm font-black text-slate-900 leading-tight">{c.value}</div>
            </div>
          ))}
        </div>
        {notices.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
            {copy.empty}
          </div>
        ) : (
          notices.map((n) => (
            <div key={n.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 flex items-start gap-3">
                {n.image_url && (
                  <img src={resolveMediaUrl(n.image_url)} alt="" className="w-16 h-16 rounded-lg object-cover border border-slate-100 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-brand-50 text-brand-700">
                      {n.category}
                    </span>
                    {n.is_default && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                        Default
                      </span>
                    )}
                    {n.is_pinned && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 inline-flex items-center gap-1">
                        <Pin className="w-3 h-3" /> Pinned
                      </span>
                    )}
                    {!n.is_public && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                        Hidden
                      </span>
                    )}
                    {(n.event_date || n.updated_at || n.created_at) && (
                      <span className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1">
                        <CalendarDays className="w-3 h-3" />
                        {new Date(n.event_date || n.updated_at || n.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </span>
                    )}
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 mt-1.5">{n.title}</h4>
                  {n.body && <p className="text-xs text-slate-600 mt-1 line-clamp-3 whitespace-pre-line">{n.body}</p>}
                  <p className="text-[10px] text-slate-400 mt-1.5">
                    {n.updated_at && n.updated_at !== n.created_at ? 'Updated' : 'Published'}{' '}
                    {new Date(n.updated_at || n.created_at || Date.now()).toLocaleString('en-IN', {
                      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
                    })}
                  </p>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    onClick={() => startEditNotice(n)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50"
                    title="Edit"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDeleteNotice(n.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const TITLE_HINTS = {
  Deadline: 'GSTR-3B filing date for this month',
  Compliance: 'New TDS threshold effective this quarter',
  'Service Update': 'Year-end audit slots are filling up',
  Batch: 'New morning batch starts Monday',
  Timetable: 'Studio timings for this week',
  OPD: 'Festival week OPD timings',
  Camp: 'Free health check-up camp this Sunday',
  Launch: 'New project launch this month',
  'Site Visit': 'Site visits open daily',
  Test: 'Weekly mock test schedule',
  Exam: 'Half-Yearly Exam Date Sheet (Classes VI–X)',
  Result: 'Term-I Result Declaration',
  Event: 'Annual Sports Meet — Registration Open',
  Offer: 'Refer a friend, both get a free month',
  General: 'Holiday notice',
  Update: 'We have a new website',
};

const BODY_HINTS = {
  school: 'Exam schedule, syllabus, reporting time, result link, activity instructions…',
  tax: 'Deadline, documents required, penalty note, reply steps…',
  gym: 'Batch timing, coach, spots left, what to bring…',
  hospital: 'Timings, doctor/OPD, camp location, registration steps…',
  real_estate: 'Configuration, pricing range, site-visit window, payment plan…',
};

function noticeTitleHint(copy, types) {
  const first = types?.[0];
  return TITLE_HINTS[first] || `Your first ${String(copy?.board_label || 'notice').toLowerCase()}`;
}

function noticeBodyHint(category) {
  return BODY_HINTS[String(category || '').toLowerCase()] || 'Schedule, deadline, venue or the next step for the reader…';
}

