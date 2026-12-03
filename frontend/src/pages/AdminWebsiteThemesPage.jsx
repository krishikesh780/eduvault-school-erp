import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import ThemeLivePreview from '../components/ThemeLivePreview';
import AdminAiThemeGenerator from './AdminAiThemeGenerator';

const LAYOUT_OPTIONS = [
  { id: 'emerald', label: 'Heritage Green', hint: 'Ticker + campus slider + academics showcase' },
  { id: 'crimson', label: 'International Red', hint: 'Hero admission form + lab cards + reviews' },
  { id: 'royal', label: 'Navy Portal', hint: 'Deep navy portal bar + amber showcase' },
  { id: 'indigo', label: 'Prussian Campus', hint: 'Vision grid + circulars + achievers' },
];

const SAMPLE_IMAGES = [
  '/samples/school-emerald.png',
  '/samples/school-crimson.png',
  '/samples/school-royal.png',
  '/samples/school-indigo.png',
];

const EMPTY_FORM = {
  id: null,
  key: '',
  label: '',
  tag: '',
  layout: 'emerald',
  swatch: '#00703c',
  accent: '#facc15',
  image: '/samples/school-emerald.png',
  description: '',
  design: null,
  content: null,
  is_active: true,
};

function layoutLabel(id) {
  return LAYOUT_OPTIONS.find((l) => l.id === id)?.label || id || 'Emerald';
}

function ThemeSwatches({ swatch, accent }) {
  return (
    <div className="flex items-center gap-1">
      <span className="w-4 h-4 rounded-full border border-white shadow-sm" style={{ backgroundColor: swatch }} />
      <span className="w-4 h-4 rounded-full border border-white shadow-sm" style={{ backgroundColor: accent }} />
    </div>
  );
}

export default function AdminWebsiteThemesPage() {
  const [themes, setThemes] = useState([]);
  const [previewSlug, setPreviewSlug] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [modal, setModal] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const counts = useMemo(
    () => ({
      total: themes.length,
      active: themes.filter((t) => t.is_active).length,
      custom: themes.filter((t) => !t.is_system).length,
    }),
    [themes]
  );

  async function load() {
    setLoading(true);
    try {
      const [res, samples] = await Promise.all([
        apiFetch('/website/admin/themes'),
        apiFetch('/public/website-samples').catch(() => null),
      ]);
      setThemes(Array.isArray(res?.themes) ? res.themes : []);
      if (samples?.preview_slug) setPreviewSlug(samples.preview_slug);
    } catch (err) {
      toast.error(err.message || 'Could not load website themes');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openCreate() {
    const nextIndex = themes.length + 1;
    setForm({ ...EMPTY_FORM, label: `Theme ${nextIndex}` });
    setModal(true);
  }

  function openEdit(theme) {
    setForm({
      id: theme.id,
      key: theme.key,
      label: theme.label,
      tag: theme.tag || '',
      layout: theme.layout || 'emerald',
      swatch: theme.swatch || '#00703c',
      accent: theme.accent || '#facc15',
      image: theme.image || SAMPLE_IMAGES[0],
      description: theme.description || '',
      design: theme.design && Object.keys(theme.design).length ? theme.design : null,
      content: theme.content && Object.keys(theme.content).length ? theme.content : null,
      is_active: Boolean(theme.is_active),
    });
    setModal(true);
  }

  async function save() {
    if (!form.label.trim()) {
      toast.error('Theme name is required');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        label: form.label.trim(),
        tag: form.tag.trim(),
        layout: form.layout,
        swatch: form.swatch,
        accent: form.accent,
        image: form.image.trim(),
        description: form.description.trim(),
        is_active: Boolean(form.is_active),
      };
      if (form.id) {
        if (form.design && Array.isArray(form.design.sections) && form.design.sections.length) {
          payload.design = {
            ...form.design,
            colors: { ...(form.design.colors || {}), primary: form.swatch, accent: form.accent },
          };
          payload.content = form.content || {};
        }
        await apiFetch(`/website/admin/themes/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Theme updated');
      } else {
        await apiFetch('/website/admin/themes', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Theme created');
      }
      setModal(false);
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not save the theme');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(theme) {
    setBusy(`toggle-${theme.id}`);
    try {
      await apiFetch(`/website/admin/themes/${theme.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !theme.is_active }),
      });
      setThemes((prev) => prev.map((t) => (t.id === theme.id ? { ...t, is_active: !t.is_active } : t)));
    } catch (err) {
      toast.error(err.message || 'Could not update the theme');
    } finally {
      setBusy('');
    }
  }

  async function remove(theme) {
    if (!window.confirm(`Delete "${theme.label}"? This cannot be undone.`)) return;
    setBusy(`delete-${theme.id}`);
    try {
      await apiFetch(`/website/admin/themes/${theme.id}`, { method: 'DELETE' });
      toast.success('Theme deleted');
      setThemes((prev) => prev.filter((t) => t.id !== theme.id));
    } catch (err) {
      toast.error(err.message || 'Could not delete the theme');
    } finally {
      setBusy('');
    }
  }

  async function move(theme, direction) {
    const index = themes.findIndex((t) => t.id === theme.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= themes.length) return;
    const next = [...themes];
    [next[index], next[target]] = [next[target], next[index]];
    setThemes(next);
    setBusy('order');
    try {
      await apiFetch('/website/admin/themes/reorder', {
        method: 'POST',
        body: JSON.stringify({ order: next.map((t) => t.key) }),
      });
    } catch (err) {
      toast.error(err.message || 'Could not save the new order');
      await load();
    } finally {
      setBusy('');
    }
  }

  const previewHref = (key) =>
    previewSlug ? `/school/${previewSlug}?preview_theme=${encodeURIComponent(key)}` : '';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-100 bg-white px-4 py-3">
        <div>
          <h1 className="text-xl font-black text-[#1D2B4F]">Website Themes</h1>
          <p className="text-[11px] text-gray-500">
            {counts.total} themes · {counts.active} live · {counts.custom} custom
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-orange-200 bg-white text-xs font-semibold text-[#1D2B4F] hover:bg-orange-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setAiOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#EE6330] bg-orange-50 text-xs font-bold text-[#c2461c] hover:bg-orange-100"
          >
            <Sparkles className="w-4 h-4" /> AI Theme Studio
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE6330] text-xs font-bold text-white hover:bg-[#d9561f]"
          >
            <Plus className="w-4 h-4" /> Add New Theme
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading themes…
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {themes.map((theme, index) => (
            <div
              key={theme.id}
              className={`rounded-2xl border bg-white overflow-hidden shadow-sm transition hover:shadow-md ${
                theme.is_active ? 'border-orange-100' : 'border-gray-200 opacity-60'
              }`}
            >
              <div className="relative h-44 bg-gray-100 overflow-hidden">
                {(theme.design && theme.design.sections?.length) || !previewSlug ? (
                  <ThemeLivePreview
                    src={`/theme-preview/${encodeURIComponent(theme.key)}`}
                    title={`${theme.label} live preview`}
                    height={640}
                  />
                ) : (
                  <ThemeLivePreview
                    src={`/school/${previewSlug}?preview_theme=${encodeURIComponent(theme.key)}`}
                    title={`${theme.label} live preview`}
                    height={640}
                  />
                )}
                <span
                  className={`absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    theme.is_active ? 'bg-emerald-500 text-white' : 'bg-gray-700 text-white'
                  }`}
                >
                  {theme.is_active ? 'Live' : 'Off'}
                </span>
              </div>

              <div className="px-4 pt-3 pb-2">
                <div className="flex items-center gap-2">
                  <ThemeSwatches swatch={theme.swatch} accent={theme.accent} />
                  <span className="text-sm font-bold text-[#1D2B4F] truncate">{theme.label}</span>
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-100 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                    {String(theme.category || 'school').replace(/_/g, ' ')}
                  </span>
                  {theme.source === 'ai' && (
                    <span className="ml-auto shrink-0 px-1.5 py-0.5 rounded bg-orange-100 text-[9px] font-black uppercase tracking-wide text-[#c2461c]">AI</span>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-gray-500 truncate">
                  {theme.tag || layoutLabel(theme.layout)}
                </div>
              </div>

              <div className="flex items-center gap-1.5 px-3 pb-3">
                {previewHref(theme.key) && (
                  <a
                    href={previewHref(theme.key)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#1D2B4F] text-[11px] font-bold text-white hover:bg-[#16233c]"
                  >
                    <ExternalLink className="w-3 h-3" /> Preview
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(theme)}
                  className="px-2 py-1.5 rounded-lg border border-gray-200 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleActive(theme)}
                  disabled={busy === `toggle-${theme.id}`}
                  title={theme.is_active ? 'Disable' : 'Enable'}
                  className="px-2 py-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  {theme.is_active ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => move(theme, -1)}
                  disabled={index === 0 || busy === 'order'}
                  title="Move up"
                  className="px-2 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => move(theme, 1)}
                  disabled={index === themes.length - 1 || busy === 'order'}
                  title="Move down"
                  className="px-2 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                {!theme.is_system && (
                  <button
                    type="button"
                    onClick={() => remove(theme)}
                    disabled={busy === `delete-${theme.id}`}
                    title="Delete theme"
                    className="px-2 py-1.5 rounded-lg border border-red-100 text-red-600 hover:bg-red-50 disabled:opacity-40"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={openCreate}
            className="rounded-2xl border-2 border-dashed border-orange-200 bg-[#FFFDF9] min-h-[240px] flex flex-col items-center justify-center gap-2 text-[#EE6330] hover:bg-orange-50"
          >
            <Plus className="w-7 h-7" />
            <span className="text-xs font-bold">Add New Theme</span>
          </button>
        </div>
      )}

      {aiOpen && (
        <AdminAiThemeGenerator
          onClose={() => setAiOpen(false)}
          onSaved={() => load()}
        />
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl my-8">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
                <Sparkles className="w-4 h-4 text-[#EE6330]" />
                {form.id ? 'Edit Theme' : 'Add New Theme'}
              </div>
              <button type="button" onClick={() => setModal(false)} className="p-1 rounded-md text-gray-400 hover:bg-gray-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Theme name</span>
                  <input
                    value={form.label}
                    onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                    placeholder="e.g. Theme 5 · Modern Green"
                    className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Tag / board</span>
                  <input
                    value={form.tag}
                    onChange={(e) => setForm((f) => ({ ...f, tag: e.target.value }))}
                    placeholder="e.g. Theme 5 · CBSE"
                    className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]"
                  />
                </label>
              </div>

              <div>
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Layout family</span>
                <div className="mt-1 grid gap-2 sm:grid-cols-2">
                  {LAYOUT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, layout: opt.id }))}
                      className={`text-left px-3 py-2 rounded-lg border ${
                        form.layout === opt.id
                          ? 'border-[#EE6330] bg-orange-50'
                          : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-[#1D2B4F]">
                        {opt.label}
                        {form.layout === opt.id && <Check className="w-3.5 h-3.5 text-[#EE6330]" />}
                      </div>
                      <div className="text-[10px] text-gray-500 mt-0.5">{opt.hint}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Primary colour</span>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={form.swatch}
                      onChange={(e) => setForm((f) => ({ ...f, swatch: e.target.value }))}
                      className="w-9 h-9 rounded cursor-pointer border border-gray-200 bg-white"
                    />
                    <input
                      value={form.swatch}
                      onChange={(e) => setForm((f) => ({ ...f, swatch: e.target.value }))}
                      className="w-28 px-2 py-2 text-xs font-mono border border-gray-200 rounded-lg"
                    />
                  </div>
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Accent colour</span>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={form.accent}
                      onChange={(e) => setForm((f) => ({ ...f, accent: e.target.value }))}
                      className="w-9 h-9 rounded cursor-pointer border border-gray-200 bg-white"
                    />
                    <input
                      value={form.accent}
                      onChange={(e) => setForm((f) => ({ ...f, accent: e.target.value }))}
                      className="w-28 px-2 py-2 text-xs font-mono border border-gray-200 rounded-lg"
                    />
                  </div>
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                    Live preview (exactly what clients see)
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-600">LIVE</span>
                </div>
                <div className="mt-1 rounded-lg border border-gray-200 overflow-hidden h-40">
                  {previewSlug && form.id ? (
                    <ThemeLivePreview
                      src={`/school/${previewSlug}?preview_theme=${encodeURIComponent(
                        themes.find((t) => t.id === form.id)?.key || form.layout
                      )}`}
                      title="Theme live preview"
                      height={600}
                    />
                  ) : (
                    <div
                      className="w-full h-full flex items-center justify-center text-white text-xs font-bold"
                      style={{ background: `linear-gradient(135deg, ${form.swatch}, ${form.accent})` }}
                    >
                      {form.label || 'New theme'} · save to see live render
                    </div>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-gray-500">
                  नई theme save करने के बाद उसका असली render यहाँ दिखेगा।
                </p>
              </div>

              <div>
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                  Fallback thumbnail (only if live preview fails)
                </span>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {SAMPLE_IMAGES.map((img) => (
                    <button
                      key={img}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, image: img }))}
                      className={`w-16 h-12 rounded-md overflow-hidden border-2 ${
                        form.image === img ? 'border-[#EE6330]' : 'border-gray-200'
                      }`}
                    >
                      <img src={resolveMediaUrl(img)} alt="sample" className="w-full h-full object-cover" />
                    </button>
                  ))}
                  <input
                    value={form.image}
                    onChange={(e) => setForm((f) => ({ ...f, image: e.target.value }))}
                    placeholder="/samples/... or https://…"
                    className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-gray-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              {form.design && Array.isArray(form.design.sections) && form.design.sections.length > 0 && (
                <div className="rounded-xl border border-orange-200 bg-[#FFFDF9] p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-[#c2461c]">AI design &amp; content</span>
                    <span className="text-[10px] text-gray-500">layout · hero · section order</span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Hero style</span>
                      <select
                        value={form.design.hero_style || 'split'}
                        onChange={(e) => setForm((f) => ({ ...f, design: { ...f.design, hero_style: e.target.value } }))}
                        className="mt-1 w-full px-2 py-1.5 text-xs border border-gray-200 rounded-lg bg-white"
                      >
                        {['split', 'full-image', 'gradient', 'minimal'].map((v) => (
                          <option key={v} value={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Typography</span>
                      <select
                        value={form.design.font_pair || 'modern'}
                        onChange={(e) => setForm((f) => ({ ...f, design: { ...f.design, font_pair: e.target.value } }))}
                        className="mt-1 w-full px-2 py-1.5 text-xs border border-gray-200 rounded-lg bg-white"
                      >
                        {['modern', 'classic', 'editorial', 'geometric'].map((v) => (
                          <option key={v} value={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Hero headline</span>
                    <input
                      value={form.content?.hero_title || ''}
                      onChange={(e) => setForm((f) => ({ ...f, content: { ...(f.content || {}), hero_title: e.target.value } }))}
                      className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Hero subtitle</span>
                    <textarea
                      value={form.content?.hero_subtitle || ''}
                      onChange={(e) => setForm((f) => ({ ...f, content: { ...(f.content || {}), hero_subtitle: e.target.value } }))}
                      rows={2}
                      className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white"
                    />
                  </label>

                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Section order</span>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {form.design.sections.map((s, i) => (
                        <span key={`${s}-${i}`} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded bg-white border border-gray-200 text-[10px] font-bold text-gray-700">
                          {s}
                          <button
                            type="button"
                            disabled={i === 0}
                            onClick={() => {
                              const next = [...form.design.sections];
                              [next[i - 1], next[i]] = [next[i], next[i - 1]];
                              setForm((f) => ({ ...f, design: { ...f.design, sections: next } }));
                            }}
                            className="px-1 text-gray-400 hover:text-[#EE6330] disabled:opacity-30"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={i === form.design.sections.length - 1}
                            onClick={() => {
                              const next = [...form.design.sections];
                              [next[i + 1], next[i]] = [next[i], next[i + 1]];
                              setForm((f) => ({ ...f, design: { ...f.design, sections: next } }));
                            }}
                            className="px-1 text-gray-400 hover:text-[#EE6330] disabled:opacity-30"
                          >
                            ↓
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Description</span>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  rows={2}
                  placeholder="Short description shown on the theme card."
                  className="mt-1 w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]"
                />
              </label>

              <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2">
                <div>
                  <div className="text-xs font-semibold text-[#1D2B4F]">Live for clients</div>
                  <div className="text-[10px] text-gray-500">Disabled themes disappear from the builder and sample gallery.</div>
                </div>
                <button
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, is_active: !f.is_active }))}
                  className={`w-11 h-6 rounded-full transition-colors ${form.is_active ? 'bg-emerald-500' : 'bg-gray-300'}`}
                >
                  <span
                    className={`block w-5 h-5 bg-white rounded-full shadow transition-transform ${
                      form.is_active ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-5 py-3">
              <button
                type="button"
                onClick={() => setModal(false)}
                className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE6330] text-xs font-bold text-white hover:bg-[#d9561f] disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                {form.id ? 'Save Changes' : 'Create Theme'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
