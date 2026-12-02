import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  Tablet,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import AiWebsitePreviewFrame from './AiWebsitePreviewFrame';
import AiChatComposer from './AiChatComposer';
import { SITE_SAMPLE_THEMES, siteThemeById } from '../lib/siteThemes';

const QUICK_PROMPTS = [
  'Premium CBSE school with strong board results',
  'Modern school with STEM, robotics and sports',
  'Warm, traditional school with 25 years legacy',
];

// Same 3-stage conversational build the client sees — theme + photos are AI-picked.
const STEPS = [
  { id: 'chat', label: 'Tell AI' },
  { id: 'content', label: 'AI writes content' },
  { id: 'review', label: 'Review & publish' },
];

const BUILD_STEPS = [
  { at: 15, label: 'Reading the school profile' },
  { at: 40, label: 'Choosing theme & photos' },
  { at: 78, label: 'Writing content for every page' },
  { at: 96, label: 'Checking pages before review' },
];

const DEVICES = [
  { id: 'mobile', icon: Smartphone },
  { id: 'tablet', icon: Tablet },
  { id: 'desktop', icon: Monitor },
];

export default function AdminAiWebsiteBuilder({ schoolId, website, onWebsite, onPublished }) {
  const base = `/website/admin/clients/${schoolId}/ai-builder`;
  const [state, setState] = useState(null);
  const [site, setSite] = useState(website || null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState('chat');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [device, setDevice] = useState('desktop');
  const [progress, setProgress] = useState(0);
  const [messages, setMessages] = useState([]);
  const [logo, setLogo] = useState({ url: '', theme: '' });
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoSkipped, setLogoSkipped] = useState(false);

  const prefill = state?.prefill || {};
  // The logo comes first: its colour picks the theme, exactly like the client flow.
  const askLogo = !logoSkipped && !logo.theme && step === 'chat';

  async function handleUseExistingLogo() {
    const url = logo.url || prefill.logo_url;
    if (!url) return;
    setLogoBusy(true);
    try {
      const data = await apiFetch('/website/logo-theme', {
        method: 'POST',
        body: JSON.stringify({ url }),
      });
      setLogo({ url: data.logo_url || url, theme: data.theme || '' });
      toast.success(`Brand colour detected — ${data.theme} theme selected.`);
    } catch (err) {
      toast.error(err.message || 'Could not read the logo colours');
    } finally {
      setLogoBusy(false);
    }
  }

  async function handleLogoUpload(file) {
    if (!file) return;
    setLogoBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const data = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      setLogo({ url: data.url, theme: data.suggested_theme || '' });
      if (data.suggested_theme) {
        toast.success(`Logo added — ${data.suggested_theme} brand theme selected.`);
      } else {
        toast.success('Logo added');
      }
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setLogoBusy(false);
    }
  }

  const known = useMemo(
    () =>
      [
        { label: 'School', value: prefill.school_name },
        { label: 'Board', value: (prefill.board || '').replace(/\s*Affiliated$/i, '') },
        { label: 'City', value: prefill.city },
        { label: 'Principal', value: prefill.principal_name },
        { label: 'Phone', value: prefill.phone },
        { label: 'Email', value: prefill.email },
      ].filter((k) => k.value),
    [prefill.board, prefill.city, prefill.email, prefill.phone, prefill.principal_name, prefill.school_name]
  );

  async function loadToken() {
    try {
      const res = await apiFetch(`${base}/preview-token`);
      if (res?.preview_url) setPreviewUrl(res.preview_url);
      return res?.preview_url || '';
    } catch {
      return '';
    }
  }

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch(base);
      setState(res?.state || null);
      setSite(res?.website || null);
      if (res?.state?.preview) setDraft(res.state.preview);
      setStep(res?.state?.status === 'draft' && res?.state?.preview ? 'review' : 'chat');
      if (res?.state?.status === 'draft' && res?.state?.preview) loadToken();
    } catch (err) {
      toast.error(err.message || 'Could not load the AI builder');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!schoolId) return;
    setDraft(null);
    setPreviewUrl('');
    setMessages([]);
    setLogo({ url: '', theme: '' });
    setLogoSkipped(false);
    setStep('chat');
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);

  useEffect(() => {
    if (!busy) return undefined;
    setProgress(4);
    const timer = setInterval(() => {
      setProgress((p) => (p >= 94 ? 94 : Math.min(94, p + Math.max(1, Math.round((94 - p) / 8)))));
    }, 550);
    return () => clearInterval(timer);
  }, [busy]);

  async function handleSend(message) {
    if (busy) return;
    const next = [...messages, { from: 'user', text: message }];
    setMessages(next);
    setBusy(true);
    try {
      const res = await apiFetch(`${base}/quick-generate`, {
        method: 'POST',
        body: JSON.stringify({
          one_liner: next.map((m) => m.text).join(' ').slice(0, 900),
          auto_theme: !logo.theme,
          theme: logo.theme || '',
          tone: 'warm',
          language: 'English',
          logo_url: logo.url || prefill.logo_url || '',
          school_name: prefill.school_name || '',
          principal_name: prefill.principal_name || '',
          board: prefill.board || '',
          city: prefill.city || '',
          phone: prefill.phone || '',
          email: prefill.email || '',
          address: prefill.address || '',
          classes: prefill.classes || '',
        }),
      });
      setState(res?.state || null);
      setSite(res?.website || null);
      onWebsite?.(res?.website);
      setDraft(res?.state?.preview || null);
      setProgress(100);
      await loadToken();
      setMessages((prev) => [
        ...prev,
        { from: 'ai', text: 'Website is ready. Review it below and publish when it looks right.' },
      ]);
      setStep('review');
      toast.success('Draft ready — review and publish.');
    } catch (err) {
      setStep('chat');
      const raw = err.message || '';
      const friendly =
        /401|api key/i.test(raw)
          ? 'The AI provider key is not valid right now.'
          : raw.length > 140
            ? `${raw.slice(0, 140)}…`
            : raw || 'Please try again.';
      setMessages((prev) => [...prev, { from: 'ai', text: `Build failed. ${friendly}` }]);
      toast.error('AI generation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish() {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await apiFetch(`${base}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          tagline: draft.tagline,
          hero_title: draft.hero_title,
          hero_subtitle: draft.hero_subtitle,
          about_description: draft.about?.description,
          principal_message: draft.about?.principal_message,
          admission_notice: draft.admissions?.admission_notice,
          classes_offered: draft.academics?.classes_offered,
          phone: draft.contact?.phone,
          email: draft.contact?.email,
          address: draft.contact?.address,
          city: draft.contact?.city,
          school_hours: draft.contact?.school_hours,
          theme: draft.theme,
          publish: true,
        }),
      });
      setState(res?.state || null);
      setSite(res?.website || null);
      setDraft(res?.state?.preview || draft);
      onWebsite?.(res?.website);
      onPublished?.(res?.website);
      toast.success('Website published for this client.');
    } catch (err) {
      toast.error(err.message || 'Publish failed');
    } finally {
      setBusy(false);
    }
  }

  const tone = useMemo(() => siteThemeById(draft?.theme) || SITE_SAMPLE_THEMES[0], [draft?.theme]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-gray-500 py-6 justify-center">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading AI builder…
      </div>
    );
  }

  if (!state?.configured) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
        AI is not configured. Add the API key in AI Studio settings.
      </div>
    );
  }

  const stepIdx = busy ? 1 : STEPS.findIndex((s) => s.id === step);

  return (
    <div className="rounded-xl border border-orange-100 overflow-hidden bg-white">
      <div className="flex items-center gap-1 px-2.5 py-2 bg-[#FFFDF9] border-b border-orange-100">
        {STEPS.map((s, i) => {
          const active = s.id === (busy ? 'content' : step);
          const done = stepIdx > i;
          return (
            <React.Fragment key={s.id}>
              <button
                type="button"
                disabled={busy || (s.id === 'review' && !draft)}
                onClick={() => setStep(s.id)}
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-bold transition disabled:opacity-40 ${
                  active ? 'bg-[#1D2B4F] text-white' : done ? 'text-emerald-700' : 'text-gray-500 hover:bg-white'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[8px] font-black ${
                    active ? 'bg-white/20' : done ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'
                  }`}
                >
                  {done ? <CheckCircle2 className="w-2.5 h-2.5" /> : i + 1}
                </span>
                {s.label}
              </button>
              {i < STEPS.length - 1 && <span className="text-gray-300 text-[10px]">›</span>}
            </React.Fragment>
          );
        })}
        <div className="ml-auto flex items-center gap-1">
          {site?.slug && (
            <a
              href={`/school/${site.slug}`}
              target="_blank"
              rel="noreferrer"
              title="Open client website"
              className="p-1.5 rounded-md border border-orange-200 text-gray-500 hover:text-[#EE6330]"
            >
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <button
            type="button"
            onClick={load}
            title="Reload builder"
            className="p-1.5 rounded-md border border-orange-200 text-gray-500 hover:text-[#EE6330]"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {step === 'chat' && (
        <div className="p-2.5">
          <AiChatComposer
            schoolName={prefill.school_name}
            known={known}
            messages={messages}
            busy={busy}
            disabled={askLogo}
            disabledNote={askLogo ? 'Upload the logo above (or tap Skip) to continue.' : ''}
            quickPrompts={askLogo ? [] : QUICK_PROMPTS}
            progress={progress}
            buildSteps={BUILD_STEPS}
            askLogo={askLogo}
            showLogoCard={!logoSkipped}
            logo={{ url: logo.url || prefill.logo_url || '', theme: logo.theme }}
            logoBusy={logoBusy}
            onLogoUpload={handleLogoUpload}
            onUseExistingLogo={handleUseExistingLogo}
            onSkipLogo={() => setLogoSkipped(true)}
            onSend={handleSend}
          />
        </div>
      )}

      {step === 'review' && (
        <div className="p-2.5 space-y-2">
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <div className="min-w-0 flex-1 text-[11px] font-bold text-emerald-900 truncate">
              Website is ready — review and publish
            </div>
            <button
              type="button"
              onClick={() => setStep('chat')}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-[10px] font-bold text-emerald-800"
            >
              <ChevronLeft className="w-3 h-3" /> Back
            </button>
            <button
              type="button"
              onClick={handlePublish}
              disabled={busy}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
              Publish
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {DEVICES.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDevice(d.id)}
                  title={d.id}
                  className={`p-1 rounded border ${
                    device === d.id ? 'bg-[#1D2B4F] text-white border-[#1D2B4F]' : 'border-orange-200 text-gray-500'
                  }`}
                >
                  <d.icon className="w-3 h-3" />
                </button>
              ))}
              <button
                type="button"
                onClick={loadToken}
                title="Refresh preview"
                className="p-1 rounded border border-orange-200 text-gray-500"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>
            {site?.slug && (
              <a
                href={`/school/${site.slug}?preview_theme=${encodeURIComponent(draft?.theme || '')}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-orange-200 text-[10px] font-bold text-[#1D2B4F]"
              >
                <ExternalLink className="w-3 h-3" /> Open
              </a>
            )}
          </div>

          <AiWebsitePreviewFrame src={previewUrl} device={device} height={460} title="Website review" />
        </div>
      )}
    </div>
  );
}
