import React, { useEffect, useMemo, useRef, useState } from 'react';
import WebsiteNoticesPanel from './WebsiteNoticesPanel';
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
import { useAuth } from '../context/AuthContext';
import AiWebsitePreviewFrame from './AiWebsitePreviewFrame';
import WebsiteGalleryManager from './WebsiteGalleryManager';
import WebsiteVideoManager from './WebsiteVideoManager';
import WebsiteReviewsManager from './WebsiteReviewsManager';
import AdminSitePagesEditor from './AdminSitePagesEditor';
import { THEME_IMAGE_SLOTS } from '../lib/themeImages';
import { galleryPhotosOf } from '../lib/galleryPhotos';
import { mergeLiveSamples, normalizeSiteTheme, SITE_SAMPLE_THEMES, siteThemeById } from '../lib/siteThemes';
import { FONT_CATALOG, FONT_SCOPES, FONT_WEIGHTS, resolveFontChoice } from '../lib/siteFonts';
import { siteHref } from '../lib/siteRoutes';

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
  const { school: account } = useAuth();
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
  const [font, setFont] = useState({ family: '', scope: 'all', weight: 'regular' });
  const [fontSaving, setFontSaving] = useState(false);
  const [entitlements, setEntitlements] = useState(null);
  const logoRef = useRef(null);

  const set = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  function hydrate(data, themeList = SITE_SAMPLE_THEMES) {
    setSite(data);
    const ids = (Array.isArray(themeList) && themeList.length ? themeList : SITE_SAMPLE_THEMES).map((t) => t.id);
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
      theme_color: normalizeSiteTheme(data.theme_color, ids),
    });
    setThemeImages(data.theme_images && typeof data.theme_images === 'object' ? data.theme_images : {});
    setPhotos(galleryPhotosOf(data));
    const f = data?.theme_controls?.font;
    setFont(f && typeof f === 'object' ? { family: f.family || '', scope: f.scope || 'all', weight: f.weight || 'regular' } : { family: '', scope: 'all', weight: 'regular' });
  }

  async function load() {
    try {
      const [data, sampleRes, ent] = await Promise.all([
        apiFetch('/website/me'),
        apiFetch('/public/website-samples').catch(() => null),
        apiFetch('/billing/me/entitlements').catch(() => null),
      ]);
      if (ent) setEntitlements(ent);
      const myCat = account?.business_category || 'school';
      const rawSamples = Array.isArray(sampleRes?.samples) ? sampleRes.samples : [];
      const mine = rawSamples.filter((s) => (s.category || 'school') === myCat);
      const usable = mine.length ? mine : rawSamples;
      const liveSamples = usable.length ? mergeLiveSamples(usable) : SITE_SAMPLE_THEMES;
      hydrate(data, liveSamples);
      if (data.exists && data.slug) setPreviewSlug(data.slug);
      if (usable.length) setSamples(liveSamples);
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

  const activeTheme = useMemo(() => siteThemeById(form.theme_color, samples), [form.theme_color, samples]);
  const fontChoice = resolveFontChoice({ font });
  const usingOwnSite = Boolean(site?.exists) && !!previewSlug && previewSlug === site?.slug;
  const slug = previewSlug || site?.slug || 'delhi-public-international-academy';
  const siteBase = site?.public_path || siteHref(site?.category || account?.business_category, slug);
  const previewSrc = `${siteBase}?preview_theme=${encodeURIComponent(form.theme_color)}${
    usingOwnSite ? '&own=1' : ''
  }&_v=${refreshKey}`;
  const idx = Math.max(0, samples.findIndex((t) => t.id === form.theme_color));

  // Plan gate: themes outside the client's tier stay visible but locked.
  const allowedThemeIds = Array.isArray(entitlements?.allowed_themes) ? entitlements.allowed_themes : null;
  const themeLocked = (themeId) => Boolean(allowedThemeIds) && !allowedThemeIds.includes(themeId);
  const canEditMoreThemes = (themeId) => {
    if (!entitlements) return true;
    const cap = Number(entitlements?.limits?.theme_edits_per_month || 0);
    if (cap === 0) return true;
    if ((entitlements?.usage?.themes_edited || []).includes(themeId)) return true;
    return Number(entitlements?.usage?.theme_edits_used || 0) < cap;
  };

  async function selectTheme(themeId) {
    if (themeId === form.theme_color) return;
    if (themeLocked(themeId)) {
      toast.error(`This design is not included in your ${entitlements?.plan?.name || 'current'} plan. Upgrade to unlock it.`);
      return;
    }
    if (!canEditMoreThemes(themeId)) {
      toast.error('Monthly theme-edit limit reached. Upgrade your plan or ask the platform team for more.');
      return;
    }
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
    const usable = samples.filter((t) => !themeLocked(t.id));
    const list = usable.length ? usable : samples;
    const pos = Math.max(0, list.findIndex((t) => t.id === form.theme_color));
    selectTheme(list[(pos + delta + list.length) % list.length].id);
  }

  async function persistFont(next) {
    setFontSaving(true);
    try {
      const controls = { ...(site?.theme_controls || {}), font: next };
      const res = await apiFetch('/website/me/theme-controls', {
        method: 'PUT',
        body: JSON.stringify({ theme_controls: controls }),
      });
      const saved = res?.theme_controls?.font || next;
      setFont({ family: saved.family || '', scope: saved.scope || 'all', weight: saved.weight || 'regular' });
      if (res?.website) setSite(res.website);
      else setSite((prev) => (prev ? { ...prev, theme_controls: res?.theme_controls || controls } : prev));
      setRefreshKey((k) => k + 1);
      toast.success('Font applied — live on every theme');
    } catch (err) {
      toast.error(err.message || 'Could not save font');
    } finally {
      setFontSaving(false);
    }
  }

  function saveFontChoice() {
    const choice = resolveFontChoice({ font });
    return persistFont({ family: choice.family, scope: choice.scope, weight: choice.weight });
  }

  function resetFontChoice() {
    return persistFont({ family: '', scope: 'all', weight: 'regular' });
  }

  async function handleLogo(file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      set('logo_url', data.url);
      // The logo's dominant colour becomes the website theme automatically.
      if (data.suggested_theme && data.suggested_theme !== form.theme_color) {
        set('theme_color', data.suggested_theme);
        setRefreshKey((k) => k + 1);
        await apiFetch('/website/me/content', {
          method: 'PUT',
          body: JSON.stringify({ theme_color: data.suggested_theme, logo_url: data.url }),
        });
        toast.success(`Logo uploaded — theme matched to your brand (${data.suggested_theme}).`);
      } else {
        toast.success('Logo uploaded');
      }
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
            <div className="flex items-center gap-2">
              {entitlements?.plan?.name && (
                <span
                  className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600"
                  title="Theme edits are counted per distinct design each month."
                >
                  {entitlements.plan.name} · {entitlements.usage?.theme_edits_used ?? 0}/
                  {Number(entitlements.limits?.theme_edits_per_month || 0) || '∞'} edits
                </span>
              )}
              <span className="text-[10px] sm:text-[11px] font-black text-slate-500 tabular-nums">{idx + 1} / {samples.length}</span>
            </div>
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
                title={themeLocked(t.id) ? 'Upgrade to unlock this design' : t.label}
                className={`h-1.5 rounded-full transition-all ${
                  themeLocked(t.id)
                    ? 'w-1.5 bg-slate-200 opacity-50 cursor-not-allowed'
                    : t.id === form.theme_color
                      ? 'w-6 bg-slate-900'
                      : 'w-1.5 bg-slate-300 hover:bg-slate-400'
                }`}
              />
            ))}
          </div>

          {/* Typography — one font chooser that works on every theme & category */}
          <div className="px-3 sm:px-4 pb-3 space-y-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 sm:p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-slate-900">
                  Website font <span className="text-slate-400 font-semibold">· applies to every theme</span>
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${fontChoice.isDefault ? 'bg-white text-slate-500 border-slate-200' : 'bg-brand-50 text-brand-700 border-brand-200'}`}>
                  {fontChoice.isDefault ? 'Theme default' : fontChoice.label}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <select
                  value={fontChoice.family || 'default'}
                  onChange={(e) => setFont((f) => ({ ...f, family: e.target.value }))}
                  className="w-full px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
                  aria-label="Font family"
                >
                  {FONT_CATALOG.map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>
                <select
                  value={fontChoice.scope}
                  onChange={(e) => setFont((f) => ({ ...f, scope: e.target.value }))}
                  className="w-full px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
                  aria-label="Apply font to"
                >
                  {FONT_SCOPES.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
                <select
                  value={fontChoice.weight}
                  onChange={(e) => setFont((f) => ({ ...f, weight: e.target.value }))}
                  className="w-full px-2 py-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
                  aria-label="Font weight"
                >
                  {FONT_WEIGHTS.map((w) => (
                    <option key={w.id} value={w.id}>{w.label}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 bg-white text-[12px] font-bold text-slate-800 truncate"
                  style={{ fontFamily: fontChoice.isDefault ? undefined : fontChoice.stack, fontWeight: Number(fontChoice.weightValue) }}
                >
                  Aa — {form.brand_name || 'Your business'} 123
                </span>
                <button
                  type="button"
                  onClick={saveFontChoice}
                  disabled={fontSaving}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-600 text-white text-[10px] font-bold hover:bg-brand-700 disabled:opacity-50"
                >
                  {fontSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Apply
                </button>
                <button
                  type="button"
                  onClick={resetFontChoice}
                  disabled={fontSaving}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Reset default
                </button>
              </div>
            </div>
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

          <div className="px-2 sm:px-3 pb-3">
            <WebsiteVideoManager
              website={site}
              onChange={(next, saved) => {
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
            <h2 className="text-xs sm:text-sm font-black text-slate-900">My Website · Step 3 — Edit every page, section &amp; text</h2>
            <button
              type="button"
              onClick={onBuildWithAi}
              className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-700 hover:underline"
            >
              <Sparkles className="w-3 h-3" /> Fill with AI
            </button>
          </div>

          <div className="p-2 sm:p-3">
            <AdminSitePagesEditor
              scope="client"
              website={site || {}}
              onSaved={(next) => next && hydrate({ ...(site || {}), ...next }, samples)}
            />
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
              onClick={() => setStep('reviews')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800"
            >
              Reviews <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {step === 'reviews' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200">
            <h2 className="text-xs sm:text-sm font-black text-slate-900">My Website · Customer reviews</h2>
            <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5">
              Approve, hide or add reviews. Add the feedback your team has collected — only approved reviews go live on your website.
            </p>
          </div>
          <div className="p-3 sm:p-4">
            <WebsiteReviewsManager />
          </div>
          <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('content')}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Back
            </button>
            <button
              type="button"
              onClick={() => setStep('notices')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800"
            >
              Next <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {step === 'notices' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200">
            <h2 className="text-xs sm:text-sm font-black text-slate-900">My Website · Notices &amp; updates</h2>
            <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5">
              Exam, result, holiday and activity notices published straight to the website notice board.
            </p>
          </div>
          <div className="p-3 sm:p-4">
            <WebsiteNoticesPanel />
          </div>
          <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep('reviews')}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Back
            </button>
            <button
              type="button"
              onClick={() => setStep('review')}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-black hover:bg-slate-800"
            >
              Review &amp; publish <ArrowRight className="w-3.5 h-3.5" />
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
                  href={siteBase}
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
