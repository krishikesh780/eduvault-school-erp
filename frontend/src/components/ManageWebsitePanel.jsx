import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import WebsiteNoticesPanel from './WebsiteNoticesPanel';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ExternalLink,
  Eye,
  Globe,
  LayoutGrid,
  Loader2,
  Pencil,
  RefreshCw,
  Save,
  Sparkles,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageSkeleton } from './ui/Loading';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import AiWebsitePreviewFrame from './AiWebsitePreviewFrame';
import WebsiteGalleryManager from './WebsiteGalleryManager';
import WebsiteVideoManager from './WebsiteVideoManager';
import WebsiteReviewsManager from './WebsiteReviewsManager';
import AdminSitePagesEditor from './AdminSitePagesEditor';
import AdminThemeContentPanel from './AdminThemeContentPanel';
import UpgradeDialog from './UpgradeDialog';
import ThemeLivePreview from './ThemeLivePreview';
import { THEME_IMAGE_SLOTS } from '../lib/themeImages';
import { galleryPhotosOf } from '../lib/galleryPhotos';
import {
  defaultThemeForCategory,
  mergeLiveSamples,
  normalizeSiteTheme,
  orderThemesForCategory,
  SITE_SAMPLE_THEMES,
} from '../lib/siteThemes';
import { canPreviewOwnSite, resolvePreviewUrl } from '../lib/sitePreview';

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
  // Signed owner preview for draft sites: the public route 404s until publish.
  const [previewAuth, setPreviewAuth] = useState(null);
  const [demoSlug, setDemoSlug] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState('');
  const [device, setDevice] = useState('desktop');
  const [refreshKey, setRefreshKey] = useState(0);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [entitlements, setEntitlements] = useState(null);
  const navigate = useNavigate();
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
  }

  async function load() {
    try {
      const [data, sampleRes, ent, auth] = await Promise.all([
        apiFetch('/website/me'),
        apiFetch('/public/website-samples').catch(() => null),
        apiFetch('/billing/me/entitlements').catch(() => null),
        // Owner preview token: without it a draft site's preview 404s.
        apiFetch('/website/me/preview').catch(() => null),
      ]);
      if (ent) setEntitlements(ent);
      if (auth) setPreviewAuth(auth);
      if (sampleRes?.preview_slug) setDemoSlug(sampleRes.preview_slug);
      // Category comes from the tenant record, not the (possibly stale) site row.
      const myCat = account?.business_category || data?.category || 'school';
      const rawSamples = Array.isArray(sampleRes?.samples) ? sampleRes.samples : [];
      const liveSamples = rawSamples.length ? mergeLiveSamples(rawSamples) : SITE_SAMPLE_THEMES;
      // Every theme stays visible; the client's own business category is first
      // and is also the default selection when nothing was chosen yet.
      const ordered = orderThemesForCategory(liveSamples, myCat);
      const stored = String(data?.theme_color || '').trim().toLowerCase();
      const page = ordered.some((t) => t.id === stored)
        ? data
        : { ...data, theme_color: defaultThemeForCategory(ordered, myCat) };
      hydrate(page, ordered);
      setSamples(ordered);
    } catch (err) {
      toast.error(err.message || 'Could not load website');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  // Own-site preview (published or tokenized draft) vs a published demo site.
  const usingOwnSite = canPreviewOwnSite(site, previewAuth);
  const previewSlugFor = (themeId, cacheBust = '') =>
    resolvePreviewUrl({
      site,
      owner: previewAuth,
      demoSlug,
      category: site?.category || account?.business_category,
      themeId,
      own: usingOwnSite,
      cacheBust,
    });
  const previewSrc = previewSlugFor(form.theme_color, refreshKey);
  const thumbSrc = (themeId) => previewSlugFor(themeId);
  // Where "View site" / "Open live site" goes: never a 404 for a draft tenant.
  const liveSiteHref = previewSlugFor('');
  // Plan gate: themes outside the client's tier stay visible but locked.
  const allowedThemeIds = Array.isArray(entitlements?.allowed_themes) ? entitlements.allowed_themes : null;
  const themeLocked = (themeId) => Boolean(allowedThemeIds) && !allowedThemeIds.includes(themeId);
  // Theme customisation (colours, sections, navbar, fonts) is a paid capability.
  // Picking another design stays part of the free website builder.
  const themeEditorOn = entitlements ? Boolean(entitlements?.features?.theme_editor) : true;
  const siteEditorOn = entitlements ? Boolean(entitlements?.features?.site_editor) : true;  const canEditMoreThemes = (themeId) => {
    if (!entitlements) return true;
    const cap = Number(entitlements?.limits?.theme_edits_per_month || 0);
    if (cap === 0) return true;
    if ((entitlements?.usage?.themes_edited || []).includes(themeId)) return true;
    return Number(entitlements?.usage?.theme_edits_used || 0) < cap;
  };

  // Active design as a catalogue row, so Step 1 can show one summary card
  // (label + swatch + industry) instead of repeating the whole grid.
  const currentTheme =
    samples.find((t) => t.id === form.theme_color) || {
      id: form.theme_color || 'emerald',
      label: form.theme_color || 'Default design',
      hex: '#1e3a8a',
      category: site?.category || account?.business_category || 'school',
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
      if (res?.website) hydrate(res.website, samples);
    } catch (err) {
      toast.error(err.message || 'Could not change design');
    }
  }

  // Super Admin parity: "Edit" opens the client's own site full-screen with the
  // floating editor pill, exactly like Clients -> View -> Edit.
  function openEditor(themeId) {
    if (themeLocked(themeId)) {
      toast.error(`This design is not included in your ${entitlements?.plan?.name || 'current'} plan. Upgrade to unlock it.`);
      return;
    }
    if (!siteEditorOn) {
      toast.error(
        `The advanced site editor is not included in ${entitlements?.plan?.name || 'your current plan'}. Upgrade to edit your pages.`
      );
      return;
    }
    navigate(`/website/edit?theme=${encodeURIComponent(themeId)}`);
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
      if (res?.website) hydrate(res.website, samples);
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
      if (res?.website) hydrate(res.website, samples);
      toast.success('Your website is live. Share the link with parents.');
    } catch (err) {
      toast.error(err.message || 'Could not make it live');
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

  if (loading) return <PageSkeleton variant="panel" />;

  return (
    <div className="space-y-3">

      {step === 'theme' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-xs sm:text-sm font-black text-slate-900">Design</h2>
            <div className="flex items-center gap-2">
              {entitlements?.plan?.name && (
                <span
                  className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600"
                  title="Theme edits are counted per distinct design each month."
                >
                  {themeEditorOn
                    ? `${entitlements.plan.name} · ${entitlements.usage?.theme_edits_used ?? 0}/${
                        Number(entitlements.limits?.theme_edits_per_month || 0) || '∞'
                      } edits`
                    : `${entitlements.plan.name} · editor not included`}
                </span>
              )}
              <span className="text-[10px] sm:text-[11px] font-black text-slate-500 tabular-nums">
                {samples.filter((t) => t.ownCategory).length || samples.length} for you · {samples.length} designs
              </span>
            </div>
          </div>

          {/* Design summary — the full catalogue (search + category filter) lives
              on its own page, so this step stays a light editing surface. */}
          <div className="p-2 sm:p-3">
            <div className="rounded-2xl border-2 border-brand-200 ring-2 ring-brand-50 overflow-hidden">
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,440px)_1fr]">
                <div className="relative bg-slate-100 border-b sm:border-b-0 sm:border-r border-slate-200 overflow-hidden">
                  <ThemeLivePreview
                    src={thumbSrc(form.theme_color)}
                    title={`${currentTheme.label} live preview`}
                    height={900}
                    viewport={1024}
                  />
                  <div className="absolute top-2 left-2 z-10 flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-full ring-2 ring-white shadow" style={{ backgroundColor: currentTheme.hex }} />
                    <span className="px-1.5 py-0.5 rounded bg-slate-900/80 text-[9px] font-bold uppercase tracking-wide text-white backdrop-blur">
                      {String(currentTheme.category || 'school').replace(/_/g, ' ')}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-brand-600 text-[9px] font-black uppercase tracking-wide text-white">
                      Selected
                    </span>
                  </div>
                </div>

                <div className="p-3 sm:p-4 flex flex-col gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Current design</div>
                    <div className="text-sm font-black text-slate-900">{currentTheme.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{currentTheme.tag || currentTheme.desc || ''}</div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Link
                      to="/website-themes"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-600 text-white text-[11px] font-bold hover:bg-brand-700"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" /> Change design
                    </Link>
                    <button
                      type="button"
                      onClick={() => openEditor(form.theme_color)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit design
                    </button>
                    {thumbSrc(form.theme_color) ? (
                      <a
                        href={thumbSrc(form.theme_color)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> View
                      </a>
                    ) : null}
                  </div>

                  <p className="text-[11px] text-slate-500 pt-1">
                    Pick a design. Your pages, photos and text stay exactly as they are.
                  </p>
                  {entitlements?.plan?.name && (
                    <span className="self-start rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      {themeEditorOn
                        ? `${entitlements.plan.name} · ${entitlements.usage?.theme_edits_used ?? 0}/${
                            Number(entitlements.limits?.theme_edits_per_month || 0) || '∞'
                          } theme edits`
                        : `${entitlements.plan.name} · theme editor upgrade required`}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Theme performance report (Growth) — views, leads and conversion for
              each design this month vs. last month. */}
          <ThemeReportCard enabled={Boolean(entitlements?.features?.theme_reports)} />

          {/* Theme controls — the exact Super Admin panel (sections, navbar, labels,
              texts, gallery mode and typography) writing to this client's own site. */}
          <div className="px-2 sm:px-3 pb-3">
            <button
              type="button"
              onClick={() => {
                if (!themeEditorOn) {
                  toast.error(
                    `The website & theme editor is not included in ${entitlements?.plan?.name || 'your current plan'}. Upgrade to customise the design.`
                  );
                  return;
                }
                setControlsOpen((v) => !v);
              }}
              aria-disabled={!themeEditorOn}
              className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                themeEditorOn
                  ? 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                  : 'border-dashed border-slate-300 bg-slate-50/60 hover:bg-slate-100'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-slate-900">
                <LayoutGrid className={`w-3.5 h-3.5 ${themeEditorOn ? 'text-brand-600' : 'text-slate-400'}`} />
                Theme controls
                <span className="text-slate-400 font-semibold">· sections, navbar, texts, gallery &amp; font</span>
              </span>
              {themeEditorOn ? (
                controlsOpen ? <ChevronUp className="w-3.5 h-3.5 text-slate-500" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              ) : (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-amber-700">
                  Upgrade
                </span>
              )}
            </button>
            {controlsOpen && themeEditorOn && (
              <div className="mt-2">
                <AdminThemeContentPanel
                  website={site || {}}
                  scope="client"
                  onSaved={(next) => {
                    if (!next) return;
                    hydrate({ ...(site || {}), ...next }, samples);
                    setRefreshKey((k) => k + 1);
                  }}
                />
              </div>
            )}
          </div>

          <div className="px-3 sm:px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBuildWithAi}
              className="text-[11px] font-bold text-slate-600 hover:text-slate-900"
            >
              Let AI write it instead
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
            <h2 className="text-xs sm:text-sm font-black text-slate-900">Photos &amp; gallery</h2>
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
            <h2 className="text-xs sm:text-sm font-black text-slate-900">Pages, sections &amp; text</h2>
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
              previewToken={site?.is_published ? '' : previewAuth?.preview_token || ''}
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
            <h2 className="text-xs sm:text-sm font-black text-slate-900">Customer reviews</h2>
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
            <h2 className="text-xs sm:text-sm font-black text-slate-900">Notices &amp; updates</h2>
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
            <h2 className="text-xs sm:text-sm font-black text-slate-900">Review &amp; go live</h2>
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
                  href={liveSiteHref}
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
                  Make it live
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

/**
 * Growth-only theme performance report: page views, leads and conversion per
 * design for this month vs. last month. The API is gated too, so the locked
 * state below is only about showing an honest upgrade prompt.
 */
function ThemeReportCard({ enabled }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setLoading(true);
    apiFetch('/website/me/theme-report')
      .then((data) => {
        if (alive) setReport(data);
      })
      .catch(() => {
        if (alive) setReport(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [enabled]);

  if (!enabled) {
    return (
      <div className="mx-2 mb-3 sm:mx-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-black text-slate-900">
              <TrendingUp className="w-3.5 h-3.5 text-brand-600" /> Theme performance report
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              See which design brings the most views and enquiries. Available on the Growth plan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setUpgradeOpen(true)}
            className="shrink-0 rounded-xl bg-brand-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-brand-700"
          >
            Upgrade
          </button>
        </div>
        <UpgradeDialog open={upgradeOpen} onClose={() => setUpgradeOpen(false)} defaultPlan="growth" />
      </div>
    );
  }

  const themes = report?.themes || [];
  const totals = report?.totals || { views: 0, leads: 0 };

  return (
    <div className="mx-2 mb-3 sm:mx-3 rounded-2xl border border-slate-200 bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-black text-slate-900">
          <TrendingUp className="w-3.5 h-3.5 text-brand-600" /> Theme performance report
        </div>
        <span className="text-[10px] font-bold text-slate-500 tabular-nums">
          {report?.period || ''}
          {report?.previous_period ? ` · vs ${report.previous_period}` : ''}
        </span>
      </div>

      {loading ? (
        <div className="py-4 text-center text-[11px] text-slate-500">Loading report…</div>
      ) : !themes.length ? (
        <p className="text-[11px] text-slate-500 mt-2">
          No traffic recorded yet this month. Views and enquiries appear here once visitors open the live site.
        </p>
      ) : (
        <>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-slate-50 p-2">
              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Views</div>
              <div className="text-sm font-black text-slate-900 tabular-nums">{totals.views}</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-2">
              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Leads</div>
              <div className="text-sm font-black text-slate-900 tabular-nums">{totals.leads}</div>
            </div>
          </div>
          <div className="mt-2 divide-y divide-slate-100">
            {themes.slice(0, 5).map((row) => (
              <div key={row.theme_key} className="flex items-center justify-between gap-2 py-1.5">
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-bold text-slate-800">{row.label || row.theme_key}</div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    <Eye className="inline w-3 h-3 mr-0.5" />
                    {row.current?.views ?? 0} views · {row.current?.leads ?? 0} leads · {row.current?.conversion ?? 0}%
                  </div>
                </div>
                <span
                  className={`shrink-0 text-[10px] font-black tabular-nums ${
                    (row.trend || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {(row.trend || 0) >= 0 ? '+' : ''}
                  {row.trend || 0}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
