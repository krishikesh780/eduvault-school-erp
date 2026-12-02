import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import AiWebsitePreviewFrame from './AiWebsitePreviewFrame';
import WebsiteGalleryManager from './WebsiteGalleryManager';
import { THEME_IMAGE_SLOTS } from '../lib/themeImages';
import { galleryPhotosOf } from '../lib/galleryPhotos';
import { mergeLiveSamples, normalizeSiteTheme, SITE_SAMPLE_THEMES, siteThemeById } from '../lib/siteThemes';

const INP =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-400';

const EMPTY = {
  brand_name: '',
  tagline: '',
  logo_url: '',
  board: '',
  hero_title: '',
  hero_subtitle: '',
  about_title: '',
  about_description: '',
  principal_message: '',
  admission_notice: '',
  classes_offered: '',
  admission_fee_note: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  school_hours: '',
  theme_color: SITE_SAMPLE_THEMES[0].id,
};

export default function ManageWebsitePanel({ step = 'theme', onStepChange, onBuildWithAi }) {
  const setStep = (next) => onStepChange?.(next);
  const [site, setSite] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [themeImages, setThemeImages] = useState({});
  const [photos, setPhotos] = useState([]);
  const [samples, setSamples] = useState(SITE_SAMPLE_THEMES);
  const [previewSlug, setPreviewSlug] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState('');
  const [device, setDevice] = useState('desktop');
  const [refreshKey, setRefreshKey] = useState(0);
  const logoRef = useRef(null);

  const set = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  function hydrate(data) {
    setSite(data);
    setForm({
      brand_name: data.brand_name || '',
      tagline: data.tagline || '',
      logo_url: data.logo_url || '',
      board: (data.board || '').replace(/ Affiliated$/i, ''),
      hero_title: data.hero_title || '',
      hero_subtitle: data.hero_subtitle || '',
      about_title: data.about_title || '',
      about_description: data.about_description || '',
      principal_message: data.principal_message || '',
      admission_notice: data.admission_notice || '',
      classes_offered: data.classes_offered || '',
      admission_fee_note: data.admission_fee_note || '',
      phone: data.phone || '',
      email: data.email || '',
      address: data.address || '',
      city: data.city || '',
      school_hours: data.school_hours || '',
      theme_color: normalizeSiteTheme(data.theme_color),
    });
    setThemeImages(data.theme_images && typeof data.theme_images === 'object' ? data.theme_images : {});
    setPhotos(galleryPhotosOf(data));
  }

  async function load() {
    try {
      const [data, sampleRes] = await Promise.all([
        apiFetch('/website/me'),
        apiFetch('/public/website-samples').catch(() => null),
      ]);
      hydrate(data);
      if (data.exists && data.slug) setPreviewSlug(data.slug);
      if (sampleRes?.samples?.length) setSamples(mergeLiveSamples(sampleRes.samples));
      if ((!data.exists || !data.slug) && sampleRes?.preview_slug) setPreviewSlug(sampleRes.preview_slug);
    } catch (err) {
      toast.error(err.message || 'Could not load website');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const activeTheme = useMemo(() => siteThemeById(form.theme_color), [form.theme_color]);
  const usingOwnSite = Boolean(site?.exists) && !!previewSlug && previewSlug === site?.slug;
  const slug = previewSlug || site?.slug || 'delhi-public-international-academy';
  const previewSrc = `/school/${slug}?preview_theme=${encodeURIComponent(form.theme_color)}${
    usingOwnSite ? '&own=1' : ''
  }&_v=${refreshKey}`;
  const idx = Math.max(0, samples.findIndex((t) => t.id === form.theme_color));

  async function selectTheme(themeId) {
    if (themeId === form.theme_color) return;
    set('theme_color', themeId);
    setRefreshKey((k) => k + 1);
    try {
      const res = await apiFetch('/website/me/content', {
        method: 'PUT',
        body: JSON.stringify({ theme_color: themeId }),
      });
      if (res?.website) hydrate(res.website);
    } catch (err) {
      toast.error(err.message || 'Could not change design');
    }
  }

  function move(delta) {
    if (!samples.length) return;
    selectTheme(samples[(idx + delta + samples.length) % samples.length].id);
  }

  async function handleLogo(file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      set('logo_url', data.url);
      toast.success('Logo uploaded');
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(silent = false) {
    setSaving(true);
    try {
      const res = await apiFetch('/website/me/content', {
        method: 'PUT',
        body: JSON.stringify({ ...form, theme_color: form.theme_color }),
      });
      if (res?.website) hydrate(res.website);
      setRefreshKey((k) => k + 1);
      if (!silent) toast.success('Saved');
      return true;
    } catch (err) {
      toast.error(err.message || 'Could not save');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    setPublishing(true);
    try {
      const saved = await handleSave(true);
      if (!saved) return;
      const res = await apiFetch('/website/me/publish', { method: 'POST', body: JSON.stringify({}) });
      if (res?.website) hydrate(res.website);
      toast.success(res?.message || 'Website is live.');
    } catch (err) {
      toast.error(err.message || 'Could not publish');
    } finally {
      setPublishing(false);
    }
  }

  async function persistImages(next, message) {
    try {
      const res = await apiFetch('/website/me/images', {
        method: 'PUT',
        body: JSON.stringify({ theme_images: next }),
      });
      const saved = res?.website?.theme_images || res?.theme_images || next;
      setThemeImages(saved && typeof saved === 'object' ? saved : next);
      setRefreshKey((k) => k + 1);
      toast.success(message);
    } catch (err) {
      toast.error(err.message || 'Could not save images');
    }
  }

  async function uploadSlot(key, file) {
    if (!file) return;
    setUploadingSlot(key);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/website-image', { method: 'POST', body: fd });
      const next = { ...themeImages, [key]: data.url };
      setThemeImages(next);
      await persistImages(next, 'Image updated');
    } catch (err) {
      toast.error(err.message || 'Image upload failed');
    } finally {
      setUploadingSlot('');
    }
  }

  async function resetSlot(key) {
    const next = { ...themeImages };
    delete next[key];
    setThemeImages(next);
    await persistImages(next, 'Image reset');
  }

  if (loading) return <div className="p-8 text-sm text-slate-500">Loading...</div>;

  return (
    <div className="space-y-3">

      {step === 'theme' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-xs sm:text-sm font-black text-slate-900">My Website · Step 1 — Live website design</h2>
            <span className="text-[10px] sm:text-[11px] font-black text-slate-500 tabular-nums">{idx + 1} / {samples.length}</span>
          </div>

          <div className="p-2 sm:p-3">
            <AiWebsitePreviewFrame src={previewSrc} device={device === 'mobile' ? 'mobile' : 'desktop'} height={device === 'mobile' ? 720 : 640} title="Website design" />
          </div>

          <div className="px-2 sm:px-3 pb-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => move(-1)}
              aria-label="Previous design"
              className="w-10 h-10 shrink-0 rounded-full border border-slate-300 bg-white text-slate-700 flex items-center justify-center hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex-1 flex items-center justify-center gap-1.5 min-w-0">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: activeTheme.hex }} />
              <span className="text-xs sm:text-sm font-black text-slate-900 truncate">{activeTheme.label}</span>
            </div>
            <button
              type="button"
              onClick={() => move(1)}
              aria-label="Next design"
              className="w-10 h-10 shrink-0 rounded-full border border-slate-300 bg-white text-slate-700 flex items-center justify-center hover:bg-slate-50"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-center gap-1.5 pb-3">
            {samples.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTheme(t.id)}
                aria-label={t.label}
                className={`h-1.5 rounded-full transition-all ${t.id === form.theme_color ? 'w-6 bg-slate-900' : 'w-1.5 bg-slate-300 hover:bg-slate-400'}`}
              />
            ))}
          </div>

          <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBuildWithAi}
              className="text-[11px] font-bold text-slate-600 hover:text-slate-900"
            >
              Build with AI
            </button>
            <button
              type="button"
              onClick={() => setStep('images')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800"
            >
              Next <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {step === 'images' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200">
            <h2 className="text-xs sm:text-sm font-black text-slate-900">My Website · Step 2 — Photos &amp; gallery</h2>
          </div>

          <div className="p-2 sm:p-3 grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
            {THEME_IMAGE_SLOTS.map((slot) => {
              const custom = themeImages[slot.key] || '';
              const busy = uploadingSlot === slot.key;
              return (
                <div key={slot.key} className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="relative aspect-[16/9] bg-slate-100">
                    <img src={custom ? resolveMediaUrl(custom) : slot.defaultUrl} alt={slot.label} className="w-full h-full object-cover" />
                    {custom && (
                      <button
                        type="button"
                        onClick={() => resetSlot(slot.key)}
                        className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-white/95 text-rose-600 text-[10px] font-bold shadow-sm"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="p-2 space-y-1.5">
                    <div className="text-[10px] font-bold text-slate-700 truncate">{slot.label}</div>
                    <label className={`inline-flex items-center justify-center gap-1 w-full px-2 py-1.5 rounded-lg bg-brand-600 text-white text-[10px] font-bold cursor-pointer hover:bg-brand-700 ${busy ? 'opacity-60 pointer-events-none' : ''}`}>
                      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                      {custom ? 'Change' : 'Upload'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          uploadSlot(slot.key, e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="px-2 sm:px-3 pb-3">
            <WebsiteGalleryManager
              website={site}
              photos={photos}
              onChange={(next, saved) => {
                setPhotos(next);
                if (saved) setSite(saved);
                setRefreshKey((k) => k + 1);
              }}
            />
          </div>

          <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('theme')}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Back
            </button>
            <button
              type="button"
              onClick={() => setStep('content')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800"
            >
              Next <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {step === 'content' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-xs sm:text-sm font-black text-slate-900">My Website · Step 3 — Edit your text &amp; contact details</h2>
            <button
              type="button"
              onClick={onBuildWithAi}
              className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-700 hover:underline"
            >
              <Sparkles className="w-3 h-3" /> Fill with AI
            </button>
          </div>

          <div className="p-3 sm:p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                {form.logo_url ? (
                  <img src={resolveMediaUrl(form.logo_url)} alt="logo" className="w-full h-full object-contain p-1" />
                ) : (
                  <Building2 className="w-4 h-4 text-slate-400" />
                )}
              </div>
              <button
                type="button"
                onClick={() => logoRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {uploading ? 'Uploading...' : form.logo_url ? 'Change logo' : 'Upload logo'}
              </button>
              <input ref={logoRef} type="file" accept="image/*" hidden onChange={(e) => handleLogo(e.target.files?.[0])} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              <Field label="School name">
                <input className={INP} value={form.brand_name} onChange={(e) => set('brand_name', e.target.value)} />
              </Field>
              <Field label="Tagline">
                <input className={INP} value={form.tagline} onChange={(e) => set('tagline', e.target.value)} />
              </Field>
              <Field label="Board">
                <input className={INP} value={form.board} onChange={(e) => set('board', e.target.value)} placeholder="CBSE" />
              </Field>
              <Field label="Classes & courses">
                <input className={INP} value={form.classes_offered} onChange={(e) => set('classes_offered', e.target.value)} />
              </Field>
              <Field label="Hero title" className="sm:col-span-2">
                <input className={INP} value={form.hero_title} onChange={(e) => set('hero_title', e.target.value)} />
              </Field>
              <Field label="Hero subtitle" className="sm:col-span-2">
                <textarea className={INP} rows={2} value={form.hero_subtitle} onChange={(e) => set('hero_subtitle', e.target.value)} />
              </Field>
              <Field label="About description" className="sm:col-span-2">
                <textarea className={INP} rows={3} value={form.about_description} onChange={(e) => set('about_description', e.target.value)} />
              </Field>
              <Field label="Principal message" className="sm:col-span-2">
                <textarea className={INP} rows={2} value={form.principal_message} onChange={(e) => set('principal_message', e.target.value)} />
              </Field>
              <Field label="Admission notice" className="sm:col-span-2">
                <textarea className={INP} rows={2} value={form.admission_notice} onChange={(e) => set('admission_notice', e.target.value)} />
              </Field>
              <Field label="Phone">
                <input className={INP} value={form.phone} onChange={(e) => set('phone', e.target.value)} />
              </Field>
              <Field label="Email">
                <input className={INP} value={form.email} onChange={(e) => set('email', e.target.value)} />
              </Field>
              <Field label="Address">
                <input className={INP} value={form.address} onChange={(e) => set('address', e.target.value)} />
              </Field>
              <Field label="City">
                <input className={INP} value={form.city} onChange={(e) => set('city', e.target.value)} />
              </Field>
            </div>
          </div>

          <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('images')}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Back
            </button>
            <button
              type="button"
              onClick={async () => {
                const ok = await handleSave();
                if (ok) setStep('review');
              }}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />} Save &amp; Next
            </button>
          </div>
        </div>
      )}

      {step === 'review' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-xs sm:text-sm font-black text-slate-900">My Website · Step 4 — Review &amp; publish changes</h2>
            <div className="flex items-center gap-1">
              {['mobile', 'tablet', 'desktop'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDevice(d)}
                  className={`text-[10px] font-bold capitalize px-1.5 sm:px-2 py-1 rounded-md border ${
                    device === d ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {d}
                </button>
              ))}
              <button type="button" onClick={() => setRefreshKey((k) => k + 1)} title="Refresh" className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-2 sm:p-3">
            <AiWebsitePreviewFrame
              src={previewSrc}
              device={device === 'mobile' ? 'mobile' : 'desktop'}
              height={device === 'mobile' ? 720 : 640}
              title="Website review"
            />
          </div>

          <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('content')}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Back
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSave()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
              </button>
              {site?.is_published ? (
                <a
                  href={`/school/${slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black hover:bg-emerald-700"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Live site
                </a>
              ) : (
                <button
                  type="button"
                  onClick={handlePublish}
                  disabled={publishing}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black hover:bg-emerald-700 disabled:opacity-60"
                >
                  {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  Publish website
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-[11px] font-bold text-slate-600 mb-1">{label}</span>
      {children}
    </label>
  );
}
