import React, { useState } from 'react';
import { Loader2, Plus, Trash2, Video, Youtube, Instagram, Facebook } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';

export const MAX_GALLERY_VIDEOS = 50;

const PROVIDERS = [
  { id: 'youtube', label: 'YouTube', icon: Youtube, color: '#ef4444', hint: 'https://youtube.com/watch?v=… or youtu.be/…' },
  { id: 'facebook', label: 'Facebook', icon: Facebook, color: '#1877f2', hint: 'https://facebook.com/yourpage/videos/…' },
  { id: 'instagram', label: 'Instagram', icon: Instagram, color: '#c13584', hint: 'https://instagram.com/reel/…' },
];

function ProviderIcon({ provider, className = 'w-3.5 h-3.5' }) {
  const row = PROVIDERS.find((p) => p.id === provider);
  const Icon = row?.icon || Video;
  return <Icon className={className} style={{ color: row?.color }} />;
}

/**
 * Shared video-gallery manager.
 * Endpoint defaults to the client API; pass `adminSchoolId` to manage a client
 * from the Super Admin panel instead.
 */
export default function WebsiteVideoManager({
  website,
  videos,
  onChange,
  compact = false,
  adminSchoolId = null,
}) {
  const list = Array.isArray(videos) ? videos : Array.isArray(website?.videos) ? website.videos : [];
  const limit = Math.max(1, Math.min(50, Number(website?.gallery_video_limit) || MAX_GALLERY_VIDEOS));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ url: '', title: '', thumb_url: '' });

  const endpoint = adminSchoolId
    ? `/website/admin/clients/${adminSchoolId}/videos`
    : '/website/me/videos';

  async function persist(next) {
    const res = await apiFetch(endpoint, {
      method: 'PUT',
      body: JSON.stringify({
        videos: next.map((v) => ({
          url: v.url,
          title: v.title || '',
          thumb_url: v.thumb_url || '',
        })),
      }),
    });
    return { saved: res?.website || null, videos: Array.isArray(res?.videos) ? res.videos : next };
  }

  async function addVideo(e) {
    e.preventDefault();
    const url = form.url.trim();
    if (!url) {
      toast.error('Paste a YouTube, Facebook or Instagram video link');
      return;
    }
    if (list.length >= limit) {
      toast.error(`Video limit is ${limit}.`);
      return;
    }
    setBusy(true);
    try {
      const res = await persist([...list, { url, title: form.title.trim(), thumb_url: form.thumb_url.trim() }]);
      if (res.videos.length === list.length) {
        toast.error('That link is not a public YouTube, Facebook or Instagram video.');
        return;
      }
      onChange?.(res.videos, res.saved);
      setForm({ url: '', title: '', thumb_url: '' });
      setOpen(false);
      toast.success('Video added');
    } catch (err) {
      toast.error(err.message || 'Could not add video');
    } finally {
      setBusy(false);
    }
  }

  async function removeAt(index) {
    setBusy(true);
    try {
      const res = await persist(list.filter((_, i) => i !== index));
      onChange?.(res.videos, res.saved);
      toast.success('Video removed');
    } catch (err) {
      toast.error(err.message || 'Could not remove video');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
        <h3 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
          <Video className="w-3.5 h-3.5 text-slate-500" /> Video Gallery
        </h3>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold text-slate-500 tabular-nums">
            {list.length} / {limit}
          </span>
          {list.length < limit && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 text-white text-[10px] font-bold"
            >
              <Plus className="w-3 h-3" /> Add
            </button>
          )}
        </div>
      </div>

      {open && (
        <form onSubmit={addVideo} className="p-2.5 border-b border-slate-200 bg-slate-50 space-y-2">
          <input
            value={form.url}
            onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
            placeholder="Paste YouTube / Facebook / Instagram video link"
            className="w-full px-2.5 py-2 text-[11px] border border-slate-300 rounded-lg bg-white font-mono"
          />
          <input
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="Title (optional) — e.g. Annual Day 2026 highlights"
            className="w-full px-2.5 py-2 text-[11px] border border-slate-300 rounded-lg bg-white"
          />
          <input
            value={form.thumb_url}
            onChange={(e) => setForm((f) => ({ ...f, thumb_url: e.target.value }))}
            placeholder="Thumbnail image URL (optional) — Facebook / Instagram need this"
            className="w-full px-2.5 py-2 text-[11px] border border-slate-300 rounded-lg bg-white font-mono"
          />
          <div className="flex flex-wrap gap-1.5">
            {PROVIDERS.map((p) => (
              <span key={p.id} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[9px] font-semibold text-slate-600">
                <ProviderIcon provider={p.id} className="w-3 h-3" /> {p.label}
              </span>
            ))}
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <button type="button" onClick={() => setOpen(false)} className="px-2.5 py-1.5 rounded-md border border-slate-300 text-[10px] font-bold text-slate-600">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-slate-900 text-white text-[10px] font-bold disabled:opacity-50">
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />} Add video
            </button>
          </div>
        </form>
      )}

      <div className={`p-2.5 grid gap-2 ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
        {list.map((v, i) => (
          <div key={`${v.url}-${i}`} className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-900 group">
            <div className="aspect-video w-full flex items-center justify-center">
              {v.thumb_url ? (
                <img src={v.thumb_url} alt={v.title || 'Video'} className="w-full h-full object-cover opacity-90" />
              ) : (
                <ProviderIcon provider={v.provider} className="w-6 h-6 opacity-70" />
              )}
            </div>
            <span className="absolute top-1 left-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/90 text-[8px] font-bold uppercase text-slate-700">
              <ProviderIcon provider={v.provider} className="w-2.5 h-2.5" />
              {v.provider || 'video'}
            </span>
            <button
              type="button"
              onClick={() => removeAt(i)}
              disabled={busy}
              aria-label="Remove video"
              className="absolute top-1 right-1 p-1 rounded-full bg-white/90 text-rose-600 shadow-sm opacity-0 group-hover:opacity-100 transition disabled:opacity-40"
            >
              <Trash2 className="w-3 h-3" />
            </button>
            {v.title && (
              <div className="absolute inset-x-0 bottom-0 bg-black/65 px-1.5 py-1 text-[9px] font-semibold text-white truncate">
                {v.title}
              </div>
            )}
          </div>
        ))}
        {!list.length && (
          <div className="col-span-full px-2 py-3 text-center text-[10px] font-semibold text-slate-500">
            No videos yet — add a public YouTube, Facebook or Instagram link.
          </div>
        )}
      </div>

      <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 text-[10px] font-semibold text-slate-500">
        Videos embed on every theme&apos;s Gallery page · max {limit} videos
      </div>
    </div>
  );
}
