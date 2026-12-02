import { useEffect, useRef, useState } from 'react';
import {
  Bell, CalendarDays, Edit3, FileText, ImagePlus, Paperclip, Pin, Plus, Trash2, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';

const EMPTY = {
  title: '', category: 'Exam', body: '', is_public: true,
  event_date: '', image_url: '', attachment_url: '', attachment_name: '', is_pinned: false,
};

const TYPES = ['Exam', 'Result', 'Event', 'Holiday', 'Admission', 'Circular', 'General'];

const fmt = (v) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/** Client-side notice board manager — publishes to the school website Notices page. */
export default function WebsiteNoticesPanel() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');
  const imageRef = useRef(null);
  const fileRef = useRef(null);

  async function load() {
    try {
      const res = await apiFetch('/notices');
      setItems(res.items || []);
    } catch (err) {
      toast.error(err.message || 'Could not load notices');
    }
  }

  useEffect(() => { load(); }, []);

  async function upload(file, kind) {
    if (!file) return;
    setBusy(kind);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch(
        kind === 'image' ? '/media/website-image' : '/media/notice-attachment',
        { method: 'POST', body: fd },
      );
      if (kind === 'image') setForm((f) => ({ ...f, image_url: res.url }));
      else setForm((f) => ({ ...f, attachment_url: res.url, attachment_name: res.name || file.name }));
      toast.success(kind === 'image' ? 'Image attached' : 'File attached');
    } catch (err) {
      toast.error(err.message || 'Upload failed');
    } finally {
      setBusy('');
      if (imageRef.current) imageRef.current.value = '';
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function save(e) {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error('Notice title is required');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/notices/${editing}`, { method: 'PUT', body: JSON.stringify(form) });
        toast.success('Notice updated on the live website');
      } else {
        await apiFetch('/notices', { method: 'POST', body: JSON.stringify(form) });
        toast.success('Notice published to the website');
      }
      setForm(EMPTY);
      setEditing(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(id) {
    if (!window.confirm('Delete this notice from the website?')) return;
    try {
      await apiFetch(`/notices/${id}`, { method: 'DELETE' });
      toast.success('Notice deleted');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  function edit(n) {
    setEditing(n.id);
    setForm({
      title: n.title || '',
      category: n.category || 'General',
      body: n.body || '',
      is_public: n.is_public !== false,
      event_date: n.event_date || '',
      image_url: n.image_url || '',
      attachment_url: n.attachment_url || '',
      attachment_name: n.attachment_name || '',
      is_pinned: Boolean(n.is_pinned),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const inputCls = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-100';

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-start gap-2.5">
        <Bell className="w-4 h-4 text-brand-600 mt-0.5 shrink-0" />
        <div className="text-[11px] leading-relaxed text-slate-600">
          <span className="font-black text-slate-900">Notices &amp; updates — exam, result, holiday, activity.</span>{' '}
          Everything published here appears on your website <span className="font-bold">Notices</span> page instantly.
          Add a photo and a PDF attachment (date sheet, syllabus, result sheet) for parents to download.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form onSubmit={save} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
              {editing ? <Edit3 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {editing ? 'Edit notice' : 'New notice'}
            </h3>
            {editing && (
              <button type="button" onClick={() => { setEditing(null); setForm(EMPTY); }} className="text-[11px] font-semibold text-slate-500 hover:text-slate-800">
                Cancel
              </button>
            )}
          </div>

          <input
            required
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Notice title — e.g. Half-Yearly Exam Date Sheet"
            className={inputCls}
          />

          <div className="grid grid-cols-2 gap-2.5">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
              {TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
            <input
              type="date"
              value={form.event_date ? form.event_date.slice(0, 10) : ''}
              onChange={(e) => setForm({ ...form, event_date: e.target.value })}
              className={inputCls}
            />
          </div>

          <textarea
            rows={4}
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Details — exam schedule, syllabus, reporting time, result link, activity instructions…"
            className={inputCls}
          />

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-500 mb-1">Image</p>
              {form.image_url ? (
                <div className="relative rounded-lg overflow-hidden border border-slate-200">
                  <img src={resolveMediaUrl(form.image_url)} alt="" className="w-full h-20 object-cover" />
                  <button type="button" onClick={() => setForm({ ...form, image_url: '' })} className="absolute top-1 right-1 p-0.5 rounded-full bg-white/90 text-slate-600 hover:text-rose-600">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => imageRef.current?.click()}
                  disabled={busy === 'image'}
                  className="w-full h-20 rounded-lg border-2 border-dashed border-slate-200 text-slate-500 text-[10px] font-bold flex flex-col items-center justify-center gap-1 hover:border-brand-400 hover:text-brand-600"
                >
                  <ImagePlus className="w-4 h-4" />
                  {busy === 'image' ? 'Uploading…' : 'Add photo'}
                </button>
              )}
              <input ref={imageRef} type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0], 'image')} />
            </div>

            <div>
              <p className="text-[10px] font-bold uppercase text-slate-500 mb-1">PDF / File</p>
              {form.attachment_url ? (
                <div className="relative h-20 rounded-lg border border-slate-200 p-2 pr-6 text-[10px] font-semibold text-slate-700 flex items-center">
                  <span className="flex items-center gap-1 truncate">
                    <FileText className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                    <span className="truncate">{form.attachment_name || 'Attachment'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, attachment_url: '', attachment_name: '' })}
                    className="absolute top-1.5 right-1.5 text-slate-400 hover:text-rose-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy === 'file'}
                  className="w-full h-20 rounded-lg border-2 border-dashed border-slate-200 text-slate-500 text-[10px] font-bold flex flex-col items-center justify-center gap-1 hover:border-brand-400 hover:text-brand-600"
                >
                  <Paperclip className="w-4 h-4" />
                  {busy === 'file' ? 'Uploading…' : 'Attach PDF'}
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt"
                className="hidden"
                onChange={(e) => upload(e.target.files?.[0], 'file')}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <input type="checkbox" checked={form.is_public} onChange={(e) => setForm({ ...form, is_public: e.target.checked })} className="rounded border-slate-300" />
              Show on website
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
              <input type="checkbox" checked={form.is_pinned} onChange={(e) => setForm({ ...form, is_pinned: e.target.checked })} className="rounded border-slate-300" />
              <Pin className="w-3 h-3" /> Pin to top
            </label>
          </div>

          <button
            type="submit"
            disabled={saving || Boolean(busy)}
            className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-60"
          >
            {saving ? 'Saving…' : editing ? 'Update notice' : 'Publish to website'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-2.5">
          {items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              No notices yet. Publish your first exam / result / activity update.
            </div>
          ) : items.map((n) => (
            <div key={n.id} className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-start gap-3">
              {n.image_url && (
                <img src={resolveMediaUrl(n.image_url)} alt="" className="w-14 h-14 rounded-lg object-cover border border-slate-100 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-brand-50 text-brand-700">{n.category}</span>
                  {n.is_pinned && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Pinned</span>
                  )}
                  {!n.is_public && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Hidden</span>
                  )}
                  {(n.event_date || n.created_at) && (
                    <span className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1">
                      <CalendarDays className="w-3 h-3" /> {fmt(n.event_date || n.created_at)}
                    </span>
                  )}
                </div>
                <h4 className="text-sm font-bold text-slate-900 mt-1">{n.title}</h4>
                {n.body && <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{n.body}</p>}
                {n.attachment_url && (
                  <a href={resolveMediaUrl(n.attachment_url)} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-brand-700 hover:underline">
                    <FileText className="w-3 h-3" /> {n.attachment_name || 'Attachment'}
                  </a>
                )}
              </div>
              <div className="flex flex-col gap-1 shrink-0">
                <button onClick={() => edit(n)} className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50" title="Edit">
                  <Edit3 className="w-4 h-4" />
                </button>
                <button onClick={() => remove(n.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="Delete">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
