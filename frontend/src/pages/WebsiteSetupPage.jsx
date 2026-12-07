import { sessionRange } from '../lib/session';
import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  ExternalLink,
  FileEdit,
  Home,
  Image as ImageIcon,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Mail,
  Palette,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { resolveThemeHex, SCHOOL_THEME_PRESETS } from '../lib/brandTheme';
import { FONT_CATALOG, FONT_SCOPES, FONT_WEIGHTS, resolveFontChoice } from '../lib/siteFonts';
import { siteHref } from '../lib/siteRoutes';
import ThemeLivePreview from '../components/ThemeLivePreview';
import { THEME_IMAGE_SLOTS } from '../lib/themeImages';

// Fallback list — live values come from /public/website-samples (single source of truth)
const FALLBACK_SAMPLE_THEMES = SCHOOL_THEME_PRESETS;

const GALLERY_CATEGORIES = [
  'Board Topper',
  'STEM & Olympiad',
  'Sports Champion',
  'Cultural & Arts',
  'Alumni Star',
  'Parent Review',
];

const PAGE_SECTIONS = [
  { id: 'home', label: 'Home Page', icon: Home },
  { id: 'admissions', label: 'Admissions', icon: ClipboardCheck },
  { id: 'academics', label: 'Academics', icon: BookOpen },
  { id: 'gallery', label: 'Student Gallery', icon: Award },
  { id: 'about', label: 'About Us', icon: Building2 },
  { id: 'contact', label: 'Contact', icon: Phone },
];

// Live mini-browser preview: renders the REAL public theme inside a scaled iframe
// (instead of a static dummy screenshot) so the school sees exactly what opens.

export default function WebsiteSetupPage() {
  const { school } = useAuth();
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingGalleryIdx, setUploadingGalleryIdx] = useState(null);
  const [uploadingImageKey, setUploadingImageKey] = useState(null);
  const [savingImages, setSavingImages] = useState(false);
  const [mainTab, setMainTab] = useState('content'); // 'content' | 'samples' | 'images'
  const [pageTab, setPageTab] = useState('home');
  const [sampleThemes, setSampleThemes] = useState(FALLBACK_SAMPLE_THEMES);
  const logoInputRef = useRef(null);
  const [aiStatus, setAiStatus] = useState({ enabled: false });
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [fontSaving, setFontSaving] = useState(false);
  const [newServiceCategory, setNewServiceCategory] = useState('');
  const [aiBrief, setAiBrief] = useState({
    school_name: '',
    board: '',
    city: '',
    address: '',
    classes: '',
    subjects: '',
    facilities: '',
    logo_url: '',
    extra_notes: '',
  });

  useEffect(() => {
    let alive = true;
    apiFetch('/public/website-samples')
      .then((res) => {
        if (alive && res?.samples?.length) {
          const myCat = school?.business_category || 'school';
          const mine = res.samples.filter((s) => (s.category || 'school') === myCat);
          const list = mine.length ? mine : res.samples.filter((s) => (s.category || 'school') === 'school');
          setSampleThemes(
            (list.length ? list : res.samples).map((s, i) => ({
              ...s,
              name: s.label || s.name || `Sample ${i + 1}`,
              tag: s.tag || `Sample ${i + 1}`,
            })),
          );
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [school?.business_category]);

  const SAMPLE_SCHOOLS = sampleThemes;

  useEffect(() => {
    if (school?.role === 'super_admin') return;
    loadMyWebsite();
    apiFetch('/website/ai/status').then((res) => setAiStatus(res || { enabled: false })).catch(() => {});
  }, [school?.role]);

  if (school?.role === 'super_admin') {
    return <Navigate to="/admin/clients?tab=schools" replace />;
  }

  async function loadMyWebsite() {
    setLoading(true);
    try {
      const data = await apiFetch('/website/me');
      setForm({
        ...data,
        requested_theme: data.requested_theme || data.theme_color || 'emerald',
        programs: Array.isArray(data.programs) ? data.programs : [],
        gallery: Array.isArray(data.gallery) ? data.gallery : [],
        theme_images: data.theme_images && typeof data.theme_images === 'object' ? data.theme_images : {},
      });
    } catch {
      toast.error('Failed to load school website details');
    } finally {
      setLoading(false);
    }
  }

  function setField(key, val) {
    setForm((prev) => ({ ...prev, [key]: val }));
  }

  function openAiPanel() {
    setAiBrief({
      school_name: form?.brand_name || school?.school_name || '',
      board: (form?.board || school?.board || '').replace(' Affiliated', ''),
      city: form?.city || school?.city || '',
      address: form?.address || '',
      classes: form?.classes_offered || '',
      subjects: '',
      facilities: '',
      logo_url: form?.logo_url || '',
      extra_notes: '',
    });
    setAiOpen(true);
  }

  async function handleAiGenerate() {
    setAiBusy(true);
    try {
      const res = await apiFetch('/website/ai/generate', {
        method: 'POST',
        body: JSON.stringify({ ...aiBrief, theme: form?.requested_theme || form?.theme_color || '' }),
      });
      if (res?.site) {
        setForm((prev) => ({
          ...prev,
          ...res.site,
          requested_theme: res.site.theme_color || prev.requested_theme,
          programs: Array.isArray(res.site.programs) ? res.site.programs : prev.programs,
          gallery: Array.isArray(res.site.gallery) ? res.site.gallery : prev.gallery,
          theme_images: res.site.theme_images || prev.theme_images || {},
        }));
      }
      setAiOpen(false);
      toast.success('AI filled every page. Review and submit your request.');
    } catch (err) {
      toast.error(err.message || 'AI generation failed');
    } finally {
      setAiBusy(false);
    }
  }

  function updateProgram(idx, field, val) {
    setForm((prev) => {
      const next = [...(prev.programs || [])];
      next[idx] = { ...next[idx], [field]: val };
      return { ...prev, programs: next };
    });
  }

  function addProgram(category = '') {
    setForm((prev) => ({
      ...prev,
      programs: [...(prev.programs || []), { title: '', description: '', category, meta: '' }],
    }));
  }

  function removeProgram(idx) {
    setForm((prev) => ({
      ...prev,
      programs: (prev.programs || []).filter((_, i) => i !== idx),
    }));
  }

  function addServiceCategory() {
    const name = newServiceCategory.trim();
    if (!name) return;
    setForm((prev) => {
      const exists = (prev.programs || []).some((p) => String(p.category || '').trim().toLowerCase() === name.toLowerCase());
      if (exists) return prev;
      return {
        ...prev,
        programs: [...(prev.programs || []), { title: '', description: '', category: name, meta: '' }],
      };
    });
    setNewServiceCategory('');
  }

  /** Remove a category heading — its services stay and move to "General". */
  function removeServiceCategory(name) {
    setForm((prev) => ({
      ...prev,
      programs: (prev.programs || []).filter((p) => {
        const same = String(p.category || '').trim() === name;
        if (!same) return true;
        return Boolean(String(p.title || '').trim());
      }).map((p) => (String(p.category || '').trim() === name ? { ...p, category: '' } : p)),
    }));
  }

  function renameServiceCategory(oldName, newName) {
    setForm((prev) => ({
      ...prev,
      programs: (prev.programs || []).map((p) =>
        String(p.category || '').trim() === oldName ? { ...p, category: newName } : p,
      ),
    }));
  }

  function setFontField(key, val) {
    setForm((prev) => ({
      ...prev,
      theme_controls: {
        ...(prev.theme_controls || {}),
        font: { ...(prev.theme_controls?.font || {}), [key]: val },
      },
    }));
  }

  async function persistFont(font, message) {
    setFontSaving(true);
    try {
      const res = await apiFetch('/website/me/theme-controls', {
        method: 'PUT',
        body: JSON.stringify({ theme_controls: { ...(form.theme_controls || {}), font } }),
      });
      setForm((prev) => ({ ...prev, theme_controls: res.theme_controls || { ...(prev.theme_controls || {}), font } }));
      toast.success(message);
    } catch (err) {
      toast.error(err.message || 'Could not save typography');
    } finally {
      setFontSaving(false);
    }
  }

  function saveFontChoice() {
    const choice = resolveFontChoice(form?.theme_controls);
    return persistFont(
      { family: choice.family, scope: choice.scope, weight: choice.weight },
      'Font applied — live on every theme',
    );
  }

  function resetFontChoice() {
    return persistFont({ family: '', scope: 'all', weight: 'regular' }, 'Font reset to the theme default');
  }

  function updateGallery(idx, field, val) {
    setForm((prev) => {
      const next = [...(prev.gallery || [])];
      next[idx] = { ...next[idx], [field]: val };
      return { ...prev, gallery: next };
    });
  }

  function addGalleryItem() {
    setForm((prev) => ({
      ...prev,
      gallery: [
        ...(prev.gallery || []),
        {
          student_name: '',
          class_or_batch: 'Class XII · Batch 2025–26',
          achievement: '',
          category: 'Board Topper',
          quote: '',
          photo_url: '',
        },
      ],
    }));
  }

  function removeGalleryItem(idx) {
    setForm((prev) => ({
      ...prev,
      gallery: (prev.gallery || []).filter((_, i) => i !== idx),
    }));
  }

  async function handleGalleryPhotoUpload(idx, file) {
    if (!file) return;
    setUploadingGalleryIdx(idx);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/gallery-photo', { method: 'POST', body: fd });
      updateGallery(idx, 'photo_url', data.url);
      toast.success('Student photo uploaded');
    } catch (err) {
      toast.error(err.message || 'Photo upload failed');
    } finally {
      setUploadingGalleryIdx(null);
    }
  }

  async function handleLogoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      setField('logo_url', data.url);
      toast.success('School crest/logo uploaded');
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  }

  async function persistThemeImages(nextImages, successMsg = 'Website image updated live!') {
    setSavingImages(true);
    try {
      const updated = await apiFetch('/website/me/images', {
        method: 'PUT',
        body: JSON.stringify({ theme_images: nextImages }),
      });
      setForm((prev) => ({ ...prev, ...updated, theme_images: updated.theme_images || {} }));
      toast.success(successMsg);
    } catch (err) {
      toast.error(err.message || 'Could not save website image');
    } finally {
      setSavingImages(false);
    }
  }

  async function handleThemeImageUpload(slotKey, file) {
    if (!file) return;
    setUploadingImageKey(slotKey);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/website-image', { method: 'POST', body: fd });
      const nextImages = { ...(form?.theme_images || {}), [slotKey]: data.url };
      setForm((prev) => ({ ...prev, theme_images: nextImages }));
      await persistThemeImages(nextImages, 'Custom image uploaded & live across Themes 1–4!');
    } catch (err) {
      toast.error(err.message || 'Image upload failed');
    } finally {
      setUploadingImageKey(null);
    }
  }

  function handleThemeImageUrlChange(slotKey, url) {
    setForm((prev) => ({
      ...prev,
      theme_images: { ...(prev.theme_images || {}), [slotKey]: url },
    }));
  }

  async function handleThemeImageReset(slotKey) {
    const nextImages = { ...(form?.theme_images || {}) };
    delete nextImages[slotKey];
    setForm((prev) => ({ ...prev, theme_images: nextImages }));
    await persistThemeImages(nextImages, 'Image reset to default');
  }

  async function submitWebsiteRequest(e) {
    if (e) e.preventDefault();
    if (!form?.brand_name?.trim()) {
      toast.error('School Name is required on Home Page');
      setMainTab('content');
      setPageTab('home');
      return;
    }
    setSubmitting(true);
    try {
      const chosenTheme = form.requested_theme || 'emerald';
      const payload = {
        brand_name: form.brand_name,
        requested_theme: chosenTheme,
        requested_domain: form.requested_domain || '',
        client_notes: form.client_notes || '',
        tagline: form.tagline || '',
        logo_url: form.logo_url || '',
        hero_title: form.hero_title || '',
        hero_subtitle: form.hero_subtitle || '',
        board: form.board || '',
        admissions_open: Boolean(form.admissions_open),
        admission_session: form.admission_session || sessionRange(),
        admission_notice: form.admission_notice || '',
        classes_offered: form.classes_offered || '',
        admission_fee_note: form.admission_fee_note || '',
        programs: form.programs || [],
        gallery: form.gallery || [],
        theme_images: form.theme_images || {},
        about_title: form.about_title || '',
        about_description: form.about_description || '',
        principal_message: form.principal_message || '',
        years_excellence: form.years_excellence || '',
        affiliation_no: form.affiliation_no || '',
        school_code: form.school_code || '',
        phone: form.phone || '',
        whatsapp: form.whatsapp || '',
        email: form.email || '',
        address: form.address || '',
        city: form.city || '',
        school_hours: form.school_hours || '',
        transport_available: Boolean(form.transport_available),
        transport_note: form.transport_note || '',
        google_maps_url: form.google_maps_url || '',
      };
      const data = await apiFetch('/website/request', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setForm(data);
      toast.success('School website request submitted!');
    } catch (err) {
      toast.error(err.message || 'Could not submit request');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || !form) {
    return <div className="p-8 text-sm text-slate-500">Loading school website request...</div>;
  }

  const hostedUrl = `${window.location.origin}${siteHref(form.category || school?.business_category, form.slug)}`;
  const liveUrl =
    form.custom_domain && form.domain_status === 'verified_ssl'
      ? `https://${form.custom_domain}`
      : hostedUrl;
  const chosenTheme = form.requested_theme || 'emerald';
  const matchedSample = SAMPLE_SCHOOLS.find((s) => s.id === chosenTheme);
  const activeHex = resolveThemeHex(chosenTheme);
  const isCustomHex = !matchedSample && /^#[0-9a-fA-F]{6}$/.test(chosenTheme);
  const selectedLabel = matchedSample ? matchedSample.name : `Custom (${activeHex.toUpperCase()})`;
  const reqStatus = form.is_published ? 'published' : form.request_status || 'not_requested';
  const currentPageIdx = PAGE_SECTIONS.findIndex((p) => p.id === pageTab);
  const fontChoice = resolveFontChoice(form?.theme_controls);
  const isEduForm = ['school', 'coaching', 'university'].includes(
    String(form.category || form.theme_category || 'school').toLowerCase(),
  );
  const serviceGroups = (() => {
    const rows = form.programs || [];
    const order = [];
    const map = new Map();
    rows.forEach((p, idx) => {
      const key = String(p.category || '').trim();
      if (!map.has(key)) {
        map.set(key, []);
        order.push(key);
      }
      map.get(key).push({ row: p, idx });
    });
    return order.map((name) => ({ name, rows: map.get(name) }));
  })();

  function copyLink() {
    navigator.clipboard.writeText(liveUrl);
    toast.success('School website link copied');
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* 1-Click AI Builder Banner */}
      <Link
        to="/ai-website-builder"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#111C3A] via-[#1E3A8A] to-[#7C2D12] px-5 py-3.5 text-white shadow-md hover:opacity-95"
      >
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-amber-300" />
          </span>
          <div>
            <div className="text-xs font-black">Build your full website with AI in 1 Click</div>
            <div className="text-[11px] text-white/70">
              Fill details once → AI writes hero, about, academics, admissions, gallery, FAQs & footer.
            </div>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-[11px] font-black">
          Open AI Builder <ArrowRight className="w-3.5 h-3.5" />
        </span>
      </Link>

      {/* Clean Compact Header */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-bold text-slate-900">School Website</h1>
            {reqStatus === 'published' ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Live
              </span>
            ) : reqStatus === 'requested' || reqStatus === 'in_progress' ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                <Clock className="w-3.5 h-3.5" />
                {reqStatus === 'in_progress' ? 'In Progress' : 'Requested'}
              </span>
            ) : (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                Draft
              </span>
            )}
          </div>
          {reqStatus === 'published' && (
            <div className="flex items-center gap-2 flex-wrap mt-1.5 text-xs text-slate-600">
              <a href={hostedUrl} target="_blank" rel="noreferrer" className="font-mono font-semibold text-brand-700 hover:underline truncate max-w-sm">
                {liveUrl}
              </a>
              {form.custom_domain && (
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-medium text-slate-600">
                  {form.domain_status === 'verified_ssl' ? 'SSL Active' : 'DNS Pending'}
                </span>
              )}
              {form.link_sent_at && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <Mail className="w-3 h-3" />
                  {form.link_sent_to}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {aiStatus.enabled && (
            <button
              type="button"
              onClick={openAiPanel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm hover:opacity-95"
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI 1-Click Build
            </button>
          )}
          {reqStatus === 'published' && (
            <>
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Link
              </button>
              <a
                href={hostedUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 shadow-sm"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Visit Website
              </a>
            </>
          )}
        </div>
      </div>

      {/* 2 Main Tabs: 1. Website Pages | 2. Sample Website & Color */}
      <div className="bg-white rounded-2xl border border-slate-200 p-1.5 flex flex-wrap items-center gap-1.5 shadow-sm w-fit">
        <button
          type="button"
          onClick={() => setMainTab('content')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
            mainTab === 'content' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <FileEdit className="w-4 h-4 shrink-0" />
          <span>1. Website Pages</span>
          <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${mainTab === 'content' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
            6 Pages
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMainTab('samples')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
            mainTab === 'samples' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <LayoutGrid className="w-4 h-4 shrink-0" />
          <span>2. Sample Website &amp; Color</span>
          <span className="w-3 h-3 rounded-full ring-2 ring-white/80 shrink-0" style={{ backgroundColor: activeHex }} />
        </button>

        <button
          type="button"
          onClick={() => setMainTab('images')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
            mainTab === 'images' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <ImageIcon className="w-4 h-4 shrink-0" />
          <span>3. Theme Images</span>
          <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${mainTab === 'images' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
            {Object.values(form.theme_images || {}).filter(Boolean).length}/{THEME_IMAGE_SLOTS.length}
          </span>
        </button>
      </div>

      {/* ================= TAB 1: WEBSITE PAGES ================= */}
      {mainTab === 'content' && (
        <form onSubmit={submitWebsiteRequest} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 pt-4 pb-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {PAGE_SECTIONS.map(({ id, label, icon: Icon }) => {
                const active = pageTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPageTab(id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                      active ? 'bg-brand-600 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setMainTab('samples')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline whitespace-nowrap"
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: activeHex }} />
              {selectedLabel}
            </button>
          </div>

          <div className="p-6 space-y-5">
            {pageTab === 'home' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Home Page, School Crest &amp; Domain</h3>
                  <p className="text-xs text-slate-500">Shown at the top of your official school website plus your preferred domain.</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">School Crest / Logo</label>
                    <div className="flex items-center gap-3">
                      <div className="w-14 h-14 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                        {form.logo_url ? (
                          <img src={resolveMediaUrl(form.logo_url)} alt="School Logo" className="w-full h-full object-contain p-1" />
                        ) : (
                          <ImagePlus className="w-5 h-5 text-slate-400" />
                        )}
                      </div>
                      <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleLogoUpload} className="hidden" />
                      <button type="button" disabled={uploadingLogo} onClick={() => logoInputRef.current?.click()} className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50">
                        {uploadingLogo ? 'Uploading...' : form.logo_url ? 'Change Logo' : 'Upload Logo'}
                      </button>
                      {form.logo_url && (
                        <button type="button" onClick={() => setField('logo_url', '')} className="p-2 rounded-lg text-rose-500 hover:bg-rose-50">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Preferred School Domain (Optional)</label>
                    <input
                      type="text"
                      value={form.requested_domain || ''}
                      onChange={(e) => setField('requested_domain', e.target.value)}
                      placeholder="e.g. www.stxavierslucknow.edu.in"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">Super Admin maps DNS &amp; SSL for your custom domain.</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">School Name *</label>
                    <input required value={form.brand_name || ''} onChange={(e) => setField('brand_name', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Board / Badge</label>
                    <input value={form.board || ''} onChange={(e) => setField('board', e.target.value)} placeholder="CBSE Affiliated · Nursery to XII" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">School Motto / Tagline</label>
                  <input value={form.tagline || ''} onChange={(e) => setField('tagline', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Hero Banner Headline</label>
                  <input value={form.hero_title || ''} onChange={(e) => setField('hero_title', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Hero Banner Subtitle</label>
                  <textarea rows={2} value={form.hero_subtitle || ''} onChange={(e) => setField('hero_subtitle', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Special Notes for Setup Team</label>
                  <textarea rows={2} value={form.client_notes || ''} onChange={(e) => setField('client_notes', e.target.value)} placeholder="Any domain notes or special website instructions..." className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              </div>
            )}

            {pageTab === 'admissions' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Admissions Page &amp; Online Form</h3>
                  <p className="text-xs text-slate-500">Every parent application submitted on your website flows directly into your Admissions Pipeline.</p>
                </div>

                <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input type="checkbox" checked={Boolean(form.admissions_open)} onChange={(e) => setField('admissions_open', e.target.checked)} className="mt-1 rounded border-slate-300 text-brand-600" />
                  <div>
                    <p className="text-sm font-bold text-slate-900">Admissions Open — Enable Live Online Application Form</p>
                    <p className="text-xs text-slate-500 mt-0.5">Parents can submit Student Name, Class, DOB &amp; Contact straight from your website.</p>
                  </div>
                </label>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Academic Session</label>
                    <input value={form.admission_session || ''} onChange={(e) => setField('admission_session', e.target.value)} placeholder={sessionRange()} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Classes Offered</label>
                    <input value={form.classes_offered || ''} onChange={(e) => setField('classes_offered', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Admission Banner / Eligibility Note</label>
                  <textarea rows={2} value={form.admission_notice || ''} onChange={(e) => setField('admission_notice', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Campus Tour / Fee Highlight</label>
                  <input value={form.admission_fee_note || ''} onChange={(e) => setField('admission_fee_note', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
              </div>
            )}

            {pageTab === 'academics' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {isEduForm ? 'Academics, Wings & Facilities' : 'Services & Categories'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isEduForm
                        ? 'Add academic wings, streams, labs and facilities. Group them under a category if you offer several streams.'
                        : 'Group your services into categories (e.g. Individuals, Business, GST) and add as many services as you need under each.'}
                    </p>
                  </div>
                  <button type="button" onClick={() => addProgram('')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-50 text-brand-700 border border-brand-200 text-xs font-semibold hover:bg-brand-100">
                    <Plus className="w-3.5 h-3.5" />
                    {isEduForm ? 'Add Program' : 'Add Service'}
                  </button>
                </div>

                {/* Add Category → services live inside it */}
                <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl border border-dashed border-brand-200 bg-brand-50/40">
                  <LayoutGrid className="w-4 h-4 text-brand-600" />
                  <input
                    value={newServiceCategory}
                    onChange={(e) => setNewServiceCategory(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addServiceCategory(); } }}
                    placeholder="New category name — e.g. Individuals, Business, GST, Audit"
                    maxLength={60}
                    className="flex-1 min-w-[220px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                  <button type="button" onClick={addServiceCategory} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700">
                    <Plus className="w-3.5 h-3.5" />
                    Add Category
                  </button>
                </div>

                <div className="space-y-4">
                  {serviceGroups.length === 0 && (
                    <p className="text-xs text-slate-500">No services yet. Add a category, then add services under it.</p>
                  )}
                  {serviceGroups.map((group) => (
                    <div key={group.name || '__general'} className="rounded-xl border border-slate-200 overflow-hidden">
                      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                        <span className="w-1.5 h-4 rounded-full bg-brand-500" />
                        <input
                          value={group.name}
                          onChange={(e) => renameServiceCategory(group.name, e.target.value)}
                          placeholder="General services"
                          maxLength={60}
                          className="flex-1 min-w-[160px] px-2 py-1 text-xs font-bold uppercase tracking-wide text-slate-700 bg-transparent border border-transparent hover:border-slate-200 focus:border-slate-300 rounded"
                        />
                        <span className="text-[11px] text-slate-400">{group.rows.filter((r) => String(r.row.title || '').trim()).length} services</span>
                        <button type="button" onClick={() => addProgram(group.name)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                          <Plus className="w-3 h-3" />
                          Add Service
                        </button>
                        {group.name && (
                          <button type="button" onClick={() => removeServiceCategory(group.name)} title="Remove category (services move to General)" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="p-3 space-y-2">
                        {group.rows.length === 0 && (
                          <p className="text-[11px] text-slate-400 px-1">No services in this category yet.</p>
                        )}
                        {group.rows.map(({ row: p, idx }) => (
                          <div key={idx} className="p-3 rounded-lg border border-slate-200 bg-white space-y-2">
                            <div className="flex items-center gap-2">
                              <input value={p.title || ''} onChange={(e) => updateProgram(idx, 'title', e.target.value)} placeholder={isEduForm ? 'Program / Wing title' : 'Service name'} className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                              <button type="button" onClick={() => removeProgram(idx)} className="p-2 rounded-lg text-rose-500 hover:bg-rose-50">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                              <textarea rows={2} value={p.description || ''} onChange={(e) => updateProgram(idx, 'description', e.target.value)} placeholder="Description..." className="md:col-span-2 w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                              <input value={p.meta || ''} onChange={(e) => updateProgram(idx, 'meta', e.target.value)} placeholder="Price / duration / eligibility (optional)" maxLength={80} className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg" />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">
                  Categories with no services are not shown on the website. Save the request below to publish changes.
                </p>
              </div>
            )}

            {pageTab === 'gallery' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Student Gallery, Achievers &amp; Testimonials</h3>
                    <p className="text-xs text-slate-500">
                      Showcase board toppers, Olympiad winners, sports stars, alumni &amp; parent reviews on your public website for school branding &amp; admission promotion.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addGalleryItem}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-50 text-brand-700 border border-brand-200 text-xs font-semibold hover:bg-brand-100"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Student / Testimonial
                  </button>
                </div>

                <div className="space-y-4">
                  {(form.gallery || []).map((g, idx) => (
                    <div key={idx} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-3">
                      <div className="flex flex-wrap items-start gap-4">
                        {/* Student Photo Upload Box */}
                        <div className="flex flex-col items-center gap-1.5 shrink-0">
                          <div className="w-20 h-20 rounded-xl border border-slate-200 bg-white overflow-hidden flex items-center justify-center">
                            {g.photo_url ? (
                              <img src={resolveMediaUrl(g.photo_url)} alt={g.student_name || 'Student'} className="w-full h-full object-cover object-top" />
                            ) : (
                              <Camera className="w-6 h-6 text-slate-300" />
                            )}
                          </div>
                          <label className="cursor-pointer px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                            {uploadingGalleryIdx === idx ? 'Uploading...' : g.photo_url ? 'Change' : 'Upload Photo'}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                handleGalleryPhotoUpload(idx, e.target.files?.[0]);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>

                        {/* Student Details & Testimonial */}
                        <div className="flex-1 min-w-[220px] space-y-2.5">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                            <input
                              value={g.student_name || ''}
                              onChange={(e) => updateGallery(idx, 'student_name', e.target.value)}
                              placeholder="Student / Parent Name *"
                              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg font-semibold"
                            />
                            <input
                              value={g.class_or_batch || ''}
                              onChange={(e) => updateGallery(idx, 'class_or_batch', e.target.value)}
                              placeholder="Class / Batch (e.g. Class XII · 2025–26)"
                              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                            />
                            <div className="flex items-center gap-1.5">
                              <select
                                value={g.category || 'Board Topper'}
                                onChange={(e) => updateGallery(idx, 'category', e.target.value)}
                                className="flex-1 px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                              >
                                {GALLERY_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>{c}</option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => removeGalleryItem(idx)}
                                className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 shrink-0"
                                title="Remove card"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <input
                            value={g.achievement || ''}
                            onChange={(e) => updateGallery(idx, 'achievement', e.target.value)}
                            placeholder="Achievement / Highlight Badge (e.g. 98.8% CBSE Topper · IIT Scholar)"
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                          />
                          <textarea
                            rows={2}
                            value={g.quote || ''}
                            onChange={(e) => updateGallery(idx, 'quote', e.target.value)}
                            placeholder="Student or Parent Testimonial quote..."
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {pageTab === 'about' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">About School, Principal Message &amp; Affiliation</h3>
                  <p className="text-xs text-slate-500">Build parent confidence with your history, Principal's note, and Affiliation credentials.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">About Heading</label>
                    <input value={form.about_title || ''} onChange={(e) => setField('about_title', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Legacy / Excellence Badge</label>
                    <input value={form.years_excellence || ''} onChange={(e) => setField('years_excellence', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">About the School</label>
                  <textarea rows={3} value={form.about_description || ''} onChange={(e) => setField('about_description', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Principal's Message</label>
                  <textarea rows={3} value={form.principal_message || ''} onChange={(e) => setField('principal_message', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Board Affiliation No.</label>
                    <input value={form.affiliation_no || ''} onChange={(e) => setField('affiliation_no', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">School Code</label>
                    <input value={form.school_code || ''} onChange={(e) => setField('school_code', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>
              </div>
            )}

            {pageTab === 'contact' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Campus Contact, Timings &amp; Transport</h3>
                  <p className="text-xs text-slate-500">Shown on your school header, Contact page &amp; WhatsApp Admissions desk.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Admissions Phone</label>
                    <input value={form.phone || ''} onChange={(e) => setField('phone', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">WhatsApp Helpdesk</label>
                    <input value={form.whatsapp || ''} onChange={(e) => setField('whatsapp', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Email (Live Link Delivery) *</label>
                    <input type="email" required value={form.email || ''} onChange={(e) => setField('email', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Campus Address</label>
                    <input value={form.address || ''} onChange={(e) => setField('address', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">City</label>
                    <input value={form.city || ''} onChange={(e) => setField('city', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">School Timings</label>
                    <input value={form.school_hours || ''} onChange={(e) => setField('school_hours', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Google Maps Link</label>
                    <input value={form.google_maps_url || ''} onChange={(e) => setField('google_maps_url', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                    <input type="checkbox" checked={Boolean(form.transport_available)} onChange={(e) => setField('transport_available', e.target.checked)} className="rounded border-slate-300 text-brand-600" />
                    School Bus / Transport Facility Available
                  </label>
                  {form.transport_available && (
                    <input value={form.transport_note || ''} onChange={(e) => setField('transport_note', e.target.value)} className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg" />
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {currentPageIdx > 0 && (
                <button type="button" onClick={() => setPageTab(PAGE_SECTIONS[currentPageIdx - 1].id)} className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100">
                  ← {PAGE_SECTIONS[currentPageIdx - 1].label}
                </button>
              )}
              {currentPageIdx < PAGE_SECTIONS.length - 1 && (
                <button type="button" onClick={() => setPageTab(PAGE_SECTIONS[currentPageIdx + 1].id)} className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100">
                  Next: {PAGE_SECTIONS[currentPageIdx + 1].label} →
                </button>
              )}
            </div>
            <button type="button" onClick={() => setMainTab('samples')} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 shadow-sm">
              Next: Sample &amp; Color
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* ================= TAB 2: THEME & COLOR ================= */}
      {mainTab === 'samples' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">Select Website Theme</h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 bg-brand-50 border border-brand-200 px-3 py-1 rounded-full whitespace-nowrap shrink-0">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: activeHex }} />
              {selectedLabel}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {SAMPLE_SCHOOLS.map((tpl) => {
              const active = chosenTheme === tpl.id;
              return (
                <div
                  key={tpl.id}
                  onClick={() => setField('requested_theme', tpl.id)}
                  className={`cursor-pointer rounded-2xl border-2 bg-white overflow-hidden transition-all shadow-sm hover:shadow-md ${
                    active ? 'border-brand-600 ring-2 ring-brand-100' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="relative bg-slate-100 border-b border-slate-200 overflow-hidden">
                    <ThemeLivePreview
                      src={`/school/${form.slug || 'delhi-public-international-academy'}?preview_theme=${tpl.id}`}
                      title={tpl.name}
                    />
                    <div className="absolute top-3 left-3 flex items-center gap-1.5 z-10">
                      <span className="w-3 h-3 rounded-full ring-2 ring-white shadow" style={{ backgroundColor: tpl.swatch }} />
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-900/80 text-white backdrop-blur">{tpl.tag}</span>
                    </div>
                    {active && (
                      <span className="absolute top-3 right-3 z-10 inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-brand-600 text-white shadow">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Selected
                      </span>
                    )}
                  </div>
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{tpl.name}</h3>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={`/school/${form.slug || 'delhi-public-international-academy'}?preview_theme=${tpl.id}`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Preview
                      </a>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setField('requested_theme', tpl.id); }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
                      >
                        {active ? 'Selected' : 'Choose'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Custom School Color Picker */}
          <div className={`bg-white rounded-2xl border-2 p-5 flex flex-wrap items-center justify-between gap-4 ${isCustomHex ? 'border-brand-600 ring-2 ring-brand-100' : 'border-slate-200'}`}>
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0" style={{ backgroundColor: activeHex }}>
                <Palette className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">Custom Brand Color</h3>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input type="color" value={activeHex} onChange={(e) => setField('requested_theme', e.target.value)} className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent" />
                <input type="text" value={chosenTheme} onChange={(e) => setField('requested_theme', e.target.value)} placeholder="#00703c" className="w-20 text-xs font-mono font-semibold text-slate-800 bg-transparent focus:outline-none uppercase" />
              </label>
              <a
                href={`/school/${form.slug || 'delhi-public-international-academy'}?preview_theme=${encodeURIComponent(activeHex)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Preview
              </a>
            </div>
          </div>

          {/* Typography — one font chooser for every theme & category */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700 shrink-0">
                  <Type className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Website Font / Typography</h3>
                  <p className="text-xs text-slate-500">Works on every theme. Pick a font, choose where it applies, then save.</p>
                </div>
              </div>
              <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${fontChoice.isDefault ? 'bg-slate-50 text-slate-600 border-slate-200' : 'bg-brand-50 text-brand-700 border-brand-200'}`}>
                {fontChoice.isDefault ? 'Theme default' : fontChoice.label}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Font family</label>
                <select
                  value={fontChoice.family || 'default'}
                  onChange={(e) => setFontField('family', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {FONT_CATALOG.map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Apply to</label>
                <select
                  value={fontChoice.scope}
                  onChange={(e) => setFontField('scope', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {FONT_SCOPES.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Weight</label>
                <select
                  value={fontChoice.weight}
                  onChange={(e) => setFontField('weight', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {FONT_WEIGHTS.map((w) => (
                    <option key={w.id} value={w.id}>{w.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-3">
              <p
                className="text-lg font-bold text-slate-900"
                style={{ fontFamily: fontChoice.isDefault ? undefined : fontChoice.stack, fontWeight: Number(fontChoice.weightValue) }}
              >
                Aa — {form.brand_name || 'Your business name'}
              </p>
              <p
                className="text-xs text-slate-500 mt-1"
                style={{ fontFamily: fontChoice.isDefault ? undefined : fontChoice.stack, fontWeight: Number(fontChoice.weightValue) }}
              >
                The quick brown fox jumps over the lazy dog. 1234567890 · ₹ $ · GST / ITR / Tax
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={saveFontChoice}
                disabled={fontSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-50"
              >
                {fontSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save &amp; Apply
              </button>
              <button
                type="button"
                onClick={resetFontChoice}
                disabled={fontSaving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset to default
              </button>
              <span className="text-[11px] text-slate-500">Applies to every theme, all categories. Headings-only or body-only are both supported.</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <button type="button" onClick={() => setMainTab('content')} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Website Pages
            </button>
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-xs text-slate-500">
                Theme: <strong className="text-slate-900">{selectedLabel}</strong> · Email: <strong className="text-slate-900">{form.email || school?.email}</strong>
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={submitWebsiteRequest}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700 disabled:opacity-50 shadow-sm"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Submitting...' : reqStatus === 'not_requested' ? 'Submit Website Request' : 'Save & Update Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: THEME IMAGES (Themes 1, 2, 3 & 4) ================= */}
      {mainTab === 'images' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Customize Website Images (all themes)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload or replace any campus image below — updates immediately across all {sampleThemes.length} school website samples.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SAMPLE_SCHOOLS.map((tpl, idx) => (
                <a
                  key={tpl.id}
                  href={`/school/${form.slug || 'delhi-public-international-academy'}?preview_theme=${tpl.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: tpl.swatch }} />
                  {tpl.name || `Sample ${idx + 1}`}
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </a>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {THEME_IMAGE_SLOTS.map((slot) => {
              const customUrl = (form.theme_images || {})[slot.key] || '';
              const previewSrc = customUrl ? resolveMediaUrl(customUrl) : slot.defaultUrl;
              const isUploading = uploadingImageKey === slot.key;

              return (
                <div key={slot.key} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
                  {/* Live Preview */}
                  <div className="relative aspect-[16/9] bg-slate-100 overflow-hidden border-b border-slate-200">
                    <img
                      src={previewSrc}
                      alt={slot.label}
                      className="w-full h-full object-cover object-center"
                    />
                    <span className={`absolute top-3 left-3 text-[11px] font-bold px-2.5 py-0.5 rounded-full shadow-sm ${
                      customUrl ? 'bg-emerald-600 text-white' : 'bg-slate-900/75 text-white backdrop-blur'
                    }`}>
                      {customUrl ? 'Custom Image' : 'Default Image'}
                    </span>
                    {customUrl && (
                      <button
                        type="button"
                        disabled={savingImages}
                        onClick={() => handleThemeImageReset(slot.key)}
                        className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 hover:bg-rose-50 text-rose-600 text-[11px] font-semibold shadow-sm"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset
                      </button>
                    )}
                  </div>

                  {/* Controls */}
                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{slot.label}</h3>
                        <span className="text-[10px] font-medium text-slate-400">{slot.recommended}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{slot.usedIn}</p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <label className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer transition-colors ${isUploading ? 'opacity-60 pointer-events-none' : ''}`}>
                          <Upload className="w-3.5 h-3.5" />
                          {isUploading ? 'Uploading...' : customUrl ? 'Replace Image' : 'Upload Custom Image'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              handleThemeImageUpload(slot.key, e.target.files?.[0]);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={customUrl}
                          onChange={(e) => handleThemeImageUrlChange(slot.key, e.target.value)}
                          placeholder="Or paste image URL (https://...)"
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] border border-slate-200 rounded-lg bg-slate-50/70 focus:bg-white focus:outline-none focus:border-brand-500"
                        />
                        <button
                          type="button"
                          disabled={savingImages}
                          onClick={() => persistThemeImages(form.theme_images || {}, `${slot.label} saved!`)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 shrink-0"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={savingImages || Object.values(form.theme_images || {}).filter(Boolean).length === 0}
              onClick={() => {
                setForm((prev) => ({ ...prev, theme_images: {} }));
                persistThemeImages({}, 'All website images reset to defaults');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset All to Defaults
            </button>
            <button
              type="button"
              disabled={savingImages}
              onClick={() => persistThemeImages(form.theme_images || {}, 'All custom website images saved & live!')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold disabled:opacity-50 shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              {savingImages ? 'Saving...' : 'Save All Theme Images'}
            </button>
          </div>
        </div>
      )}

      {aiOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#EE6330]" /> AI 1-Click Website Builder
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Fill minimum details — AI writes hero, about, admissions, academics, achievements and contact content.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { key: 'school_name', label: 'School Name *', ph: 'Sunrise Public School' },
                { key: 'board', label: 'Board', ph: 'CBSE / ICSE / IB' },
                { key: 'city', label: 'City', ph: 'New Delhi' },
                { key: 'address', label: 'Address', ph: 'Sector 12, New Delhi' },
                { key: 'classes', label: 'Classes Offered', ph: 'Nursery to Class XII' },
                { key: 'subjects', label: 'Subjects / Streams', ph: 'Science, Commerce, Humanities' },
                { key: 'facilities', label: 'Facilities', ph: 'Labs, Library, Sports, Transport' },
                { key: 'logo_url', label: 'Logo URL (optional)', ph: '/uploads/school_logos/...' },
              ].map((f) => (
                <label key={f.key} className="block">
                  <span className="text-xs font-semibold text-slate-700">{f.label}</span>
                  <input
                    type="text"
                    value={aiBrief[f.key] || ''}
                    onChange={(e) => setAiBrief((p) => ({ ...p, [f.key]: e.target.value }))}
                    placeholder={f.ph}
                    className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 focus:outline-none focus:border-brand-500"
                  />
                </label>
              ))}
              <label className="block sm:col-span-2">
                <span className="text-xs font-semibold text-slate-700">Anything else for AI?</span>
                <textarea
                  rows={2}
                  value={aiBrief.extra_notes || ''}
                  onChange={(e) => setAiBrief((p) => ({ ...p, extra_notes: e.target.value }))}
                  placeholder="e.g. CBSE affiliation no, achievements, focus areas"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 focus:outline-none focus:border-brand-500"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 p-5 border-t border-slate-100">
              <span className="text-[11px] text-slate-400">
                {aiStatus.provider ? `${aiStatus.provider} · ${aiStatus.model}` : 'AI provider'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAiOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAiGenerate}
                  disabled={aiBusy || !(aiBrief.school_name || '').trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white text-xs font-bold shadow-sm disabled:opacity-60"
                >
                  {aiBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Generating all pages…
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" /> Generate Website
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
