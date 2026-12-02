import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import {
  GALLERY_HINT,
  MAX_GALLERY_PHOTOS,
  galleryPhotosOf,
  resizeGalleryImage,
} from '../lib/galleryPhotos';

// Shared photo gallery manager (used by the AI builder and My Website).
export default function WebsiteGalleryManager({ website, photos, onChange, compact = false }) {
  const list = photos ?? galleryPhotosOf(website);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const limit = Math.max(1, Math.min(50, Number(website?.gallery_photo_limit) || MAX_GALLERY_PHOTOS));
  const remaining = Math.max(0, limit - list.length);

  async function persist(next) {
    const res = await apiFetch('/website/me/gallery', {
      method: 'PUT',
      body: JSON.stringify({ photos: next }),
    });
    return res?.website || null;
  }

  async function handleFiles(files) {
    const picked = Array.from(files || []).filter(Boolean);
    if (!picked.length) return;
    if (remaining <= 0) {
      toast.error(`Gallery limit is ${limit} photos.`);
      return;
    }
    setBusy(true);
    try {
      const next = [...list];
      for (const file of picked.slice(0, remaining)) {
        const resized = await resizeGalleryImage(file);
        const fd = new FormData();
        fd.append('file', resized);
        const media = await apiFetch('/media/gallery-photo', { method: 'POST', body: fd });
        next.push({ url: media.url, caption: '' });
      }
      const saved = await persist(next);
      onChange?.(galleryPhotosOf(saved) || next, saved);
      toast.success('Gallery updated');
    } catch (err) {
      toast.error(err.message || 'Could not upload photos');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function removeAt(index) {
    const next = list.filter((_, i) => i !== index);
    try {
      setBusy(true);
      const saved = await persist(next);
      onChange?.(galleryPhotosOf(saved) || next, saved);
    } catch (err) {
      toast.error(err.message || 'Could not remove photo');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
        <h3 className="text-xs font-black text-slate-900">Gallery Photos</h3>
        <span className="text-[10px] font-bold text-slate-500 tabular-nums">{list.length} / {limit}</span>
      </div>

      <div className="p-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {list.map((photo, i) => (
          <div key={`${photo.url}-${i}`} className="relative rounded-lg overflow-hidden border border-slate-200 aspect-[4/3] bg-slate-100 group">
            <img src={resolveMediaUrl(photo.url)} alt={photo.caption || `Gallery ${i + 1}`} className="w-full h-full object-cover" />
            <button
              type="button"
              onClick={() => removeAt(i)}
              disabled={busy}
              aria-label="Remove photo"
              className="absolute top-1 right-1 p-1 rounded-full bg-white/90 text-rose-600 shadow-sm opacity-0 group-hover:opacity-100 transition disabled:opacity-40"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}

        {remaining > 0 && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className={`aspect-[4/3] rounded-lg border-2 border-dashed border-slate-300 text-slate-500 flex flex-col items-center justify-center gap-1 hover:border-brand-400 hover:text-brand-600 disabled:opacity-50 ${compact ? 'text-[10px]' : 'text-[11px]'}`}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
            <span className="font-bold">Upload</span>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        hidden
        onChange={(e) => handleFiles(e.target.files)}
      />
      <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 text-[10px] font-semibold text-slate-500">
        {GALLERY_HINT} · max {limit} photos
      </div>
    </div>
  );
}
