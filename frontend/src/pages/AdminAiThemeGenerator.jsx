import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Loader2,
  Palette,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { stockImageSet } from '../lib/themeStockImages';

const CATEGORIES = [
  { id: 'school', label: 'K-12 School', hint: 'CBSE / ICSE / IB campus' },
  { id: 'coaching', label: 'Coaching', hint: 'JEE · NEET · CUET' },
];

const LAYOUTS = [
  { id: '', label: 'Let AI decide' },
  { id: 'emerald', label: 'Heritage' },
  { id: 'crimson', label: 'Bold' },
  { id: 'royal', label: 'Navy' },
  { id: 'indigo', label: 'Portal' },
];

const SECTION_LABEL = {
  hero: 'Hero',
  'trust-stats': 'Stats',
  about: 'About',
  programmes: 'Programmes',
  gallery: 'Gallery',
  testimonials: 'Reviews',
  faq: 'FAQ',
  contact: 'Contact',
  admissions: 'Admissions',
  results: 'Results',
};

const FIELD =
  'w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#EE6330]';

export default function AdminAiThemeGenerator({ onClose, onSaved }) {
  const [step, setStep] = useState('config'); // config | result
  const [category, setCategory] = useState('school');
  const [brand, setBrand] = useState('');
  const [notes, setNotes] = useState('');
  const [language, setLanguage] = useState('English');
  const [baseLayout, setBaseLayout] = useState('');
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState('');

  async function generate() {
    setGenerating(true);
    try {
      const res = await apiFetch('/website/admin/themes/ai-draft', {
        method: 'POST',
        body: JSON.stringify({
          category,
          brand_name: brand,
          notes,
          language,
          base_layout: baseLayout,
        }),
      });
      setDraft(res.draft);
      setStep('result');
      toast.success('AI designed a new theme');
    } catch (err) {
      toast.error(err.message || 'AI could not design the theme');
    } finally {
      setGenerating(false);
    }
  }

  function patch(key, value) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  function patchColor(key, value) {
    setDraft((d) => ({
      ...d,
      [key]: value,
      design: { ...(d.design || {}), colors: { ...((d.design || {}).colors || {}), [key === 'swatch' ? 'primary' : 'accent']: value } },
    }));
  }

  async function save(active) {
    if (!draft) return;
    setSaving(active ? 'live' : 'draft');
    try {
      const res = await apiFetch('/website/admin/themes', {
        method: 'POST',
        body: JSON.stringify({
          label: draft.label,
          tag: draft.tag,
          layout: draft.layout,
          swatch: draft.swatch,
          accent: draft.accent,
          description: draft.description,
          category: draft.category,
          source: 'ai',
          design: draft.design,
          content: draft.content,
          is_active: active,
        }),
      });
      toast.success(active ? 'Theme is live for every client' : 'Saved as draft (hidden from clients)');
      onSaved?.(res.theme);
      onClose?.();
    } catch (err) {
      toast.error(err.message || 'Could not save the theme');
    } finally {
      setSaving('');
    }
  }

  const colors = draft?.design?.colors || {};
  const sections = draft?.design?.sections || [];
  const content = draft?.content || {};

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-xl my-6">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
            <Sparkles className="w-4 h-4 text-[#EE6330]" />
            AI Theme Studio
            {step === 'result' && <span className="text-[10px] font-semibold text-gray-400">· review &amp; fix before publishing</span>}
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-md text-gray-400 hover:bg-gray-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === 'config' && (
          <>
            <div className="p-5 space-y-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">1 · Business category</div>
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategory(c.id)}
                      className={`text-left px-3 py-2 rounded-lg border ${
                        category === c.id ? 'border-[#EE6330] bg-orange-50' : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-[#1D2B4F]">
                        {c.label}
                        {category === c.id && <Check className="w-3.5 h-3.5 text-[#EE6330]" />}
                      </div>
                      <div className="text-[10px] text-gray-500 mt-0.5">{c.hint}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Brand / institute name</span>
                  <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Sunrise Public School" className={`mt-1 ${FIELD}`} />
                  <span className="text-[10px] text-gray-400">Empty = AI writes a placeholder brand</span>
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Copy language</span>
                  <select value={language} onChange={(e) => setLanguage(e.target.value)} className={`mt-1 ${FIELD}`}>
                    {['English', 'Hindi', 'Hinglish'].map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">2 · Base layout</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {LAYOUTS.map((l) => (
                    <button
                      key={l.id || 'auto'}
                      type="button"
                      onClick={() => setBaseLayout(l.id)}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold ${
                        baseLayout === l.id ? 'border-[#EE6330] bg-orange-50 text-[#1D2B4F]' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">3 · Brief for the AI (optional)</span>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="e.g. premium CBSE school in Jaipur, focus on olympiad results, green campus, warm premium feel"
                  className={`mt-1 ${FIELD}`}
                />
              </label>

              <div className="rounded-xl border border-orange-200 bg-[#FFFDF9] p-3 text-[11px] text-gray-600 leading-relaxed">
                AI designs <strong>layout order, colour tokens, typography, radius</strong> and writes{' '}
                <strong>hero, about, programmes, stats, FAQ, CTAs</strong> for the chosen category. Nothing goes live
                until you review it.
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-5 py-3">
              <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50">
                Cancel
              </button>
              <button
                type="button"
                onClick={generate}
                disabled={generating}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE6330] text-xs font-bold text-white hover:bg-[#d9561f] disabled:opacity-60"
              >
                {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                {generating ? 'Designing…' : 'Generate theme with AI'}
              </button>
            </div>
          </>
        )}

        {step === 'result' && draft && (
          <>
            <div className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 rounded-xl border border-gray-200 p-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className="w-12 h-12 rounded-xl shrink-0 flex items-center justify-center text-white"
                    style={{ background: `linear-gradient(135deg, ${colors.primary || draft.swatch}, ${colors.accent || draft.accent})` }}
                  >
                    <Palette className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-black text-[#1D2B4F] truncate">{draft.label}</div>
                    <div className="text-[11px] text-gray-500">
                      {draft.tag} · {draft.layout} layout · {draft.design?.font_pair} fonts · radius {draft.design?.radius}px
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {sections.map((s) => (
                        <span key={s} className="px-1.5 py-0.5 rounded bg-gray-100 text-[9px] font-bold uppercase tracking-wide text-gray-600">
                          {SECTION_LABEL[s] || s}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('config')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 text-[10px] font-bold text-gray-600 hover:bg-gray-50"
                >
                  <ArrowLeft className="w-3 h-3" /> Change brief
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Theme name</span>
                  <input value={draft.label} onChange={(e) => patch('label', e.target.value)} className={`mt-1 ${FIELD}`} />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Tag / board</span>
                  <input value={draft.tag} onChange={(e) => patch('tag', e.target.value)} className={`mt-1 ${FIELD}`} />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Primary</span>
                  <div className="mt-1 flex items-center gap-2">
                    <input type="color" value={colors.primary || draft.swatch} onChange={(e) => patchColor('swatch', e.target.value)} className="w-9 h-9 rounded cursor-pointer border border-gray-200 bg-white" />
                    <input value={colors.primary || draft.swatch} onChange={(e) => patchColor('swatch', e.target.value)} className="w-24 px-2 py-2 text-xs font-mono border border-gray-200 rounded-lg" />
                  </div>
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Accent</span>
                  <div className="mt-1 flex items-center gap-2">
                    <input type="color" value={colors.accent || draft.accent} onChange={(e) => patchColor('accent', e.target.value)} className="w-9 h-9 rounded cursor-pointer border border-gray-200 bg-white" />
                    <input value={colors.accent || draft.accent} onChange={(e) => patchColor('accent', e.target.value)} className="w-24 px-2 py-2 text-xs font-mono border border-gray-200 rounded-lg" />
                  </div>
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Layout</span>
                  <select value={draft.layout} onChange={(e) => patch('layout', e.target.value)} className={`mt-1 ${FIELD}`}>
                    {['emerald', 'crimson', 'royal', 'indigo'].map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="rounded-xl border border-gray-200 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Auto-matched photos (6)</div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        design: { ...(d.design || {}), image_variant: ((d.design || {}).image_variant || 0) + 1 },
                      }))
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 text-[10px] font-bold text-gray-600 hover:bg-gray-50"
                  >
                    <RefreshCw className="w-3 h-3" /> Shuffle
                  </button>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {stockImageSet(
                    draft.category,
                    `${draft.label}#${(draft.design || {}).image_variant || 0}`
                  ).map((src, i) => (
                    <img
                      key={`${src}-${i}`}
                      src={src}
                      alt="Theme photo"
                      loading="lazy"
                      className="w-full h-14 object-cover rounded-md"
                    />
                  ))}
                </div>
                <p className="text-[10px] text-gray-400">Category ke hisaab se free stock photos — school apni photos upload kare to wahi dikhengi.</p>
              </div>

              <div className="rounded-xl border border-gray-200 p-3 space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">AI copy (editable later)</div>
                <div className="text-sm font-black text-[#1D2B4F]">{content.hero_title || '—'}</div>
                <div className="text-[11px] text-gray-600">{content.hero_subtitle || content.tagline || ''}</div>
                <div className="grid gap-1 sm:grid-cols-2">
                  {(content.programmes || []).slice(0, 4).map((p, i) => (
                    <div key={i} className="text-[11px] text-gray-600 flex items-start gap-1.5">
                      <ChevronRight className="w-3 h-3 mt-0.5 text-[#EE6330] shrink-0" />
                      <span><strong>{p.title}</strong> — {p.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-5 py-3">
              <button
                type="button"
                onClick={generate}
                disabled={generating}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} /> Regenerate
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => save(false)}
                  disabled={Boolean(saving)}
                  className="px-3 py-2 rounded-lg border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                >
                  {saving === 'draft' ? 'Saving…' : 'Save as draft'}
                </button>
                <button
                  type="button"
                  onClick={() => save(true)}
                  disabled={Boolean(saving)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE6330] text-xs font-bold text-white hover:bg-[#d9561f] disabled:opacity-60"
                >
                  {saving === 'live' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Save &amp; go live
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
