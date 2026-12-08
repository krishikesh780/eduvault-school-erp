import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  Lock,
  Pencil,
  Send,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, apiStream } from '../api/client';
import { useAuth } from '../context/AuthContext';
import BuilderStepBar, { MANAGE_STEPS } from '../components/BuilderStepBar';
import ManageWebsitePanel from '../components/ManageWebsitePanel';
import WebsiteRequestWizard from '../components/WebsiteRequestWizard';
import WebsiteDomainPanel from '../components/WebsiteDomainPanel';
import AiStudioShell from '../components/ai-studio/AiStudioShell';
import AiStudioStart from '../components/ai-studio/AiStudioStart';
import useProgressiveDraft from '../lib/useProgressiveDraft';
import { parseRefine } from '../lib/aiRefineIntent';
import { siteThemeById } from '../lib/siteThemes';
import { categoryLabelFor, isEduCategory as isEduCategoryKey, useCatalog } from '../lib/catalog';
import { sitePrompts } from '../lib/sitePrompts';
import { refineActions } from '../lib/siteActions';
import { siteCopy } from '../lib/siteCategoryCopy';
import { getBrandName, useBrandName } from '../lib/brandName';
import { PageSkeleton } from '../components/ui/Loading';

const EDU_CATEGORIES = ['school', 'coaching', 'university'];

// One sentence per missing precondition. The API reports `blocked_reason`, so the
// studio states the actual cause instead of guessing from four booleans — the old
// "50 left" chip advertised a daily safety valve that the plan gate never allowed.
const BLOCKED_COPY = {
  disabled: 'AI building is switched off for this workspace right now.',
  ai_lock: 'AI website generation is paused by the platform team. Please try again later.',
  locked: 'Website locked after publishing. Request an unlock to keep building.',
  no_plan: 'No plan is assigned to this account yet, so AI builds are blocked. Ask your account manager to assign one.',
  plan_limit: "This month's AI builds are used up. Upgrade the plan for more, or keep editing the draft on the canvas.",
  daily: "Today's AI safety limit is reached. Try again tomorrow — the draft on the canvas still publishes.",
};

function blockedCopy(state, fallback = '') {
  const key = state?.blocked_reason || (state?.ai_lock ? 'ai_lock' : '');
  return BLOCKED_COPY[key] || fallback;
}

/** Mirror of the server guard: `<school> Admin` is seed junk, not a person. */
function looksLikePlaceholder(name, schoolName) {
  const value = String(name || '').trim().toLowerCase();
  if (!value) return false;
  if (['admin', 'school admin', 'administrator', 'principal', 'owner', 'test'].includes(value)) return true;
  const school = String(schoolName || '').trim().toLowerCase();
  if (school) {
    const rest = value.replace(school, '').replace(/^[\s:\-–|,]+|[\s:\-–|,]+$/g, '');
    if (['', 'admin', 'administrator', 'owner', 'principal'].includes(rest)) return true;
  }
  return /^[^,]{0,80}\badmin$/.test(value);
}

/** The quota the backend will actually enforce, in the client's words. */
function quotaLabel(state) {
  const plan = state?.plan;
  const reason = state?.blocked_reason || '';
  if (reason === 'locked') return 'Locked';
  if (reason === 'no_plan') return 'No plan';
  if (!plan || plan.assigned === false) return '';
  if (plan.unlimited) return 'Unlimited AI builds';
  if (plan.limit > 0) return `${plan.used}/${plan.limit} AI builds this month`;
  return `${state?.remaining ?? 0} left today`;
}

const BUILD_STEPS = [
  { at: 15, label: 'Reading your business details' },
  { at: 40, label: 'Choosing theme & photos' },
  { at: 78, label: 'Writing content for every page' },
  { at: 96, label: 'Checking pages before review' },
];

// Which draft key a canvas edit belongs to. The inline editor posts site-content
// paths (`theme_controls.texts.hero_title`), the draft stores flat keys.
const CANVAS_KEY_MAP = {
  tagline: 'tagline',
  hero_title: 'hero_title',
  hero_subtitle: 'hero_subtitle',
  about_title: 'about_title',
  about_description: 'about_description',
  principal_message: 'principal_message',
  admission_notice: 'admission_notice',
  classes_offered: 'classes_offered',
  admission_fee_note: 'admission_fee_note',
  footer_note: 'footer_note',
  years_excellence: 'years_excellence',
  school_hours: 'school_hours',
  transport_note: 'transport_note',
  leader_name: 'leader_name',
  leader_designation: 'leader_designation',
  leader_experience: 'leader_experience',
  leader_quote: 'leader_quote',
  board: 'board',
};

// Preview payload → the flat keys `/draft` accepts, so a restored version is
// written to the server draft (publish reads the server copy, not this state).
function previewToPatch(d) {
  if (!d) return null;
  const raw = {
    tagline: d.tagline,
    hero_title: d.hero_title,
    hero_subtitle: d.hero_subtitle,
    board: d.board,
    theme: d.theme,
    about_title: d.about?.title,
    about_description: d.about?.description,
    principal_message: d.about?.principal_message,
    leader_name: d.about?.leader_name,
    leader_designation: d.about?.leader_designation,
    admission_notice: d.admissions?.admission_notice,
    classes_offered: d.academics?.classes_offered,
    programs: d.academics?.programs,
    gallery: d.gallery,
    faqs: d.faqs,
    footer_note: d.footer?.note,
  };
  const patch = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value == null) continue;
    if (typeof value === 'string' && !value.trim()) continue;
    patch[key] = value;
  }
  return patch;
}

// Draft keys that are arrays, so a canvas "Remove" maps to a real patch.
// `path` is where the list lives in the preview payload, `patch` is the key the
// backend accepts (the draft JSON stores programmes under `programs`).
const DRAFT_LIST_KEYS = {
  programs: { path: ['academics', 'programs'], patch: 'programs' },
  gallery: { path: ['gallery'], patch: 'gallery' },
  faqs: { path: ['faqs'], patch: 'faqs' },
  highlights: { path: ['highlights'], patch: 'highlights' },
};

// Accepts both `hero_title` and `theme_controls.texts.hero_title`.
function draftKeyFromPath(path) {
  const raw = String(path || '').trim();
  if (!raw) return '';
  if (CANVAS_KEY_MAP[raw]) return CANVAS_KEY_MAP[raw];
  const tail = raw.split('.').filter(Boolean).pop() || '';
  return CANVAS_KEY_MAP[tail] || '';
}

function withCanvasParams(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url, window.location.origin);
    parsed.searchParams.set('edit', '1');
    parsed.searchParams.set('chrome', 'host');
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    const joiner = url.includes('?') ? '&' : '?';
    return `${url}${joiner}edit=1&chrome=host`;
  }
}

const STORAGE_KEY = 'eduvault-ai-builder-v4';

export default function AiWebsiteBuilderPage({ defaultTab = 'ai' }) {
  const { school } = useAuth();
  const brandName = useBrandName();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab = ['manage', 'ai', 'request'].includes(requestedTab) ? requestedTab : defaultTab;

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('chat'); // chat | building | review | done
  const [manageStep, setManageStep] = useState('theme');
  const [progress, setProgress] = useState(0);
  const [liveNote, setLiveNote] = useState('');
  // Steps the server has actually announced for the current build.
  const [stageSteps, setStageSteps] = useState([]);
  const [draft, setDraft] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [device, setDevice] = useState('desktop');
  const [messages, setMessages] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [requesting, setRequesting] = useState(false);
  // Logo drives the brand colour: uploaded logo → suggested theme is used for the build.
  const [logo, setLogo] = useState({ url: '', theme: '' });
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoSkipped, setLogoSkipped] = useState(false);
  // ── Studio state ──────────────────────────────────────────────────────────
  // Per-turn snapshots so "restore" is one click, without a version table.
  const [versions, setVersions] = useState([]);
  const [recommend, setRecommend] = useState(null);
  const [recommendBusy, setRecommendBusy] = useState(false);
  const [studioCategory, setStudioCategory] = useState('');
  const [studioTheme, setStudioTheme] = useState('');
  const [rewritesLeft, setRewritesLeft] = useState(null);
  const progressive = useProgressiveDraft();
  const restoredRef = useRef(false);
  const canvasRef = useRef(null);
  // Latest draft for the canvas bridge, which runs inside a message listener and
  // would otherwise capture the draft from the render that mounted it.
  const draftRef = useRef(null);
  draftRef.current = draft;
  // Once the client taps an industry chip, typing must not silently override it.
  const categoryTouchedRef = useRef(false);

  const setTab = (next) => setSearchParams({ tab: next }, { replace: true });
  const { items: catalogItems } = useCatalog();
  const prefill = state?.prefill || {};
  const siteCategory = prefill.category || school?.business_category || 'school';
  // The studio's industry pick wins for everything the client sees here: a gym
  // build must show gym prompts, wording and entity nouns, not the signup one.
  const activeCategory = studioCategory || siteCategory;
  const isEduCategory =
    EDU_CATEGORIES.includes(activeCategory) || isEduCategoryKey(catalogItems, activeCategory);
  const categoryLabel = categoryLabelFor(catalogItems, activeCategory) || 'Business';
  const quickPrompts = sitePrompts(activeCategory, {
    brand: prefill.school_name || school?.school_name || '',
    city: prefill.city || '',
    board: isEduCategory ? prefill.board || '' : '',
  });
  const categoryCopy = siteCopy(activeCategory);
  // Singular on purpose: "School" names the entity, "Schools" reads like a
  // plural category label copied straight off the catalog.
  const entityLabel = categoryCopy.entity || categoryLabel;

  const knownDetails = useMemo(
    () =>
      [
        { label: entityLabel, value: prefill.school_name },
        { label: isEduCategory ? 'Board' : 'Certification', value: isEduCategory ? (prefill.board || '').replace(/\s*Affiliated$/i, '') : '' },
        { label: 'City', value: prefill.city },
        // The seeder wrote "<school name> Admin" into principal_name; never show
        // it as if the client had entered a leader.
        { label: isEduCategory ? 'Principal' : 'Owner', value: looksLikePlaceholder(prefill.principal_name, prefill.school_name) ? '' : prefill.principal_name },
        { label: 'Phone', value: prefill.phone },
        { label: 'Email', value: prefill.email },
      ].filter((k) => k.value),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefill.board, prefill.city, prefill.email, prefill.phone, prefill.principal_name, prefill.school_name, entityLabel, isEduCategory]
  );

  function readSession() {
    if (restoredRef.current) return null;
    restoredRef.current = true;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  async function loadPreviewToken() {
    try {
      const res = await apiFetch('/website/ai/builder/preview-token');
      if (res?.preview_url) setPreviewUrl(res.preview_url);
      return res?.preview_url || '';
    } catch {
      return '';
    }
  }

  /** Re-run the AI-free industry guess (empty state) for a new description. */
  function detectCategory(description = '', forcedCategory = '') {
    setRecommendBusy(true);
    return apiFetch('/website/ai/builder/recommend', {
      method: 'POST',
      body: JSON.stringify({ description, category: forcedCategory }),
    })
      .then((res) => {
        if (!res) return;
        setRecommend(res);
        if (!categoryTouchedRef.current) setStudioCategory(res.detected?.key || '');
        setStudioTheme((prev) => prev || (res.themes || []).find((t) => !t.locked)?.id || '');
      })
      .catch(() => {})
      .finally(() => setRecommendBusy(false));
  }

  async function load() {
    try {
      const res = await apiFetch('/website/ai/builder');
      setState(res);
      const saved = readSession();
      if (saved?.messages?.length) setMessages(saved.messages);
      const preview = res?.preview || null;
      if (preview) setDraft(preview);
      setRewritesLeft(res?.rewrites_left ?? null);
      if (preview?.theme) setStudioTheme(preview.theme);
      // The draft's own vertical wins over the signup category: opening a gym or
      // cafe build must not label it "Schools · Board: CBSE · Principal".
      const draftCategory = preview?.category || '';
      setStudioCategory((prev) => prev || draftCategory || res?.prefill?.category || '');
      if (draftCategory && draftCategory !== res?.prefill?.category) {
        // Keep the design chips in step with the build's vertical.
        detectCategory('', draftCategory);
      }
      // Build with AI opens straight into the studio — a finished draft is
      // simply the same canvas with content in it.
      setStep(res?.is_locked ? 'done' : 'chat');
      if ((res?.status === 'draft' || res?.is_locked || res?.is_published) && res?.site_path) loadPreviewToken();
    } catch (err) {
      toast.error(err.message || 'Could not load AI builder');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (school?.role === 'super_admin') return undefined;
    load();
  }, [school?.id, school?.role]);

  // One call powers the whole empty state: detected industry, three designs the
  // plan can publish, and the details already on file. AI-free and instant.
  useEffect(() => {
    if (loading || school?.role === 'super_admin') return undefined;
    let cancelled = false;
    setRecommendBusy(true);
    apiFetch('/website/ai/builder/recommend', {
      method: 'POST',
      body: JSON.stringify({}),
    })
      .then((res) => {
        if (cancelled || !res) return;
        setRecommend(res);
        setStudioCategory((prev) => prev || res?.detected?.key || '');
        setStudioTheme((prev) => prev || (res?.themes || []).find((t) => !t.locked)?.id || '');
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRecommendBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loading, school?.role]);

  // Progress is server-driven now: every `stage` frame carries a real percentage.
  // The only local motion is a tiny hold between frames (at most +1 every 1.5 s)
  // so a slow provider does not look frozen — it can never leap ahead of the
  // server, and any `stage`/`field` frame snaps it back down to the truth.
  const lastServerPct = useRef(4);
  useEffect(() => {
    if (!busy) return undefined;
    lastServerPct.current = 4;
    setProgress(4);
    // At most +1 every 1.5 s, and never more than 8 % past the last real frame.
    // It cannot run away to 94 while the model is still thinking.
    const timer = setInterval(() => {
      setProgress((p) => {
        const ceiling = Math.min(94, lastServerPct.current + 8);
        return p >= ceiling ? p : Math.min(ceiling, p + 1);
      });
    }, 1500);
    return () => clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ messages }));
    } catch {
      /* ignore */
    }
  }, [messages]);

  const remaining = state?.remaining ?? 0;
  // `can_generate` folds the plan gate, the lock and the daily valve together, so
  // the chip, the button and the note can never disagree. `remaining` is only the
  // daily safety valve and is shown as such (never as the client's quota).
  const quotaText = state ? quotaLabel(state) : '';
  // `draft` (the preview) is never null — the server always renders the site.
  // What matters is whether an AI DRAFT exists to refine and publish.
  const hasDraft = state?.status === 'draft';
  const studioReady = hasDraft || Boolean(state?.is_published);
  // "New website" reopens the three-question start panel; the current draft is
  // snapshotted as a version first, so nothing is lost.
  const [startOver, setStartOver] = useState(false);
  const showStart = (!studioReady || startOver) && !busy;
  // AI always asks for the logo first; its colour decides the website theme.
  const askLogo = !logoSkipped && !logo.theme;
  const showLogoCard = !logoSkipped;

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
        toast.success(`Logo added — your website will use the ${data.suggested_theme} brand theme.`);
        // Keep the live site colour in sync too (also used by the Manage tab).
        apiFetch('/website/me/content', {
          method: 'PUT',
          body: JSON.stringify({ theme_color: data.suggested_theme, logo_url: data.url }),
        }).catch(() => {});
      } else {
        toast.success('Logo added');
      }
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setLogoBusy(false);
    }
  }

  // ── Studio controller ──────────────────────────────────────────────────────
  const abortRef = useRef(null);

  function pushAi(text) {
    setMessages((prev) => [...prev, { from: 'ai', text }]);
  }

  function sectionValue(section) {
    const about = draft?.about || {};
    const admissions = draft?.admissions || {};
    const academics = draft?.academics || {};
    switch (section) {
      case 'tagline':
        return draft?.tagline || '';
      case 'hero_title':
        return draft?.hero_title || '';
      case 'hero_subtitle':
        return draft?.hero_subtitle || '';
      case 'about_title':
        return about.title || '';
      case 'about_description':
        return about.description || '';
      case 'principal_message':
        return about.principal_message || '';
      case 'admission_notice':
        return admissions.admission_notice || '';
      case 'footer_note':
        return draft?.footer?.note || '';
      default:
        return '';
    }
  }

  function snapshotVersion(label) {
    if (!draft) return;
    setVersions((prev) => [
      {
        id: `${Date.now()}-${prev.length}`,
        label: label || 'Snapshot',
        at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        draft,
      },
      ...prev,
    ].slice(0, 12));
  }

  /** The full AI build — the only path that spends the plan's daily limit. */
  async function handleBuild(oneLiner, opts = {}) {
    if (busy) return;
    // Never fire a request the server will refuse: the reason is already known.
    // (`state` is undefined only before the first load, where the button is off.)
    if (state && !state.can_generate) {
      pushAi(blockedCopy(state, 'AI building is unavailable right now.'));
      return;
    }
    setStartOver(false);
    if (hasDraft) snapshotVersion('Before a rebuild');
    setBusy(true);
    setProgress(0);
    setLiveNote('');
    setStageSteps([]);
    progressive.reset();
    abortRef.current = new AbortController();
    const category = opts.category || studioCategory || siteCategory;
    const theme = opts.theme || studioTheme || '';
    // School facts only travel with an education build: a gym/law-firm draft
    // must never be handed "Board: CBSE" and "Nursery to Class XII".
    const eduBuild = EDU_CATEGORIES.includes(category) || isEduCategoryKey(catalogItems, category);
    try {
      const payload = {
        one_liner: String(oneLiner || '').slice(0, 900),
        auto_theme: !theme && !logo.theme,
        theme: logo.theme || theme || '',
        category,
        usp: String(opts.usp || '').slice(0, 240),
        tone: state?.tone || 'warm',
        language: state?.language || 'English',
        logo_url: logo.url || prefill.logo_url || '',
        school_name: prefill.school_name || school?.school_name || '',
        principal_name: eduBuild ? prefill.principal_name || '' : '',
        board: eduBuild ? prefill.board || '' : '',
        city: prefill.city || '',
        phone: prefill.phone || '',
        email: prefill.email || '',
        address: prefill.address || '',
        classes: eduBuild ? prefill.classes || '' : '',
      };
      let res = null;
      let askedPreview = false;
      let streamError = null;
      try {
        await apiStream(
          '/website/ai/builder/stream-generate',
          payload,
          (ev) => {
            if (ev.event === 'stage') {
              const pct = Math.max(4, Math.min(96, Number(ev.pct) || 0));
              lastServerPct.current = pct;
              setProgress((p) => Math.max(p, pct));
              if (ev.label) {
                setLiveNote(ev.label);
                // The checklist is built from the stages the server really sent,
                // so it never shows a step that has not started.
                setStageSteps((prev) =>
                  prev.some((s) => s.label === ev.label) ? prev : [...prev, { label: ev.label, at: pct }]
                );
              }
              // The server seeds the draft before it starts writing, so the
              // canvas can appear now and fill in with the fields below.
              if (!askedPreview && !previewUrl) {
                askedPreview = true;
                loadPreviewToken();
              }
            } else if (ev.event === 'field') {
              setProgress((p) => Math.min(96, p + 4));
              if (ev.value) setLiveNote(ev.value);
              // Paint each field on the real page as it arrives.
              if (ev.key && ev.value) progressive.apply({ [ev.key]: ev.value });
            } else if (ev.event === 'done') {
              res = ev;
            } else if (ev.event === 'error') {
              // The stream completed with HTTP 200 but the build failed inside.
              // Without this the flow fell through to "The AI returned nothing".
              streamError = new Error(ev.message || 'The AI could not finish this build.');
            }
          },
          abortRef.current?.signal
        );
        if (streamError) throw streamError;
      } catch (err) {
        if (err?.name === 'AbortError') {
          pushAi('Stopped. Your last saved version is still on the canvas — ask me to continue whenever you like.');
          return;
        }
        // A plan/auth rejection fails the same way on the fallback path, so do
        // not burn a second request (or lose the client's answers) over it.
        if (err?.status === 402 || err?.status === 403 || err?.status === 401) throw err;
        // Same rule for a provider/validation rejection: retrying costs the
        // client nothing but time, and a 200-then-error frame is not a reason to
        // spend a second generation either.
        if (err?.status) throw err;
        res = await apiFetch('/website/ai/builder/quick-generate', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      if (!res?.state) throw new Error('The AI returned nothing. Please retry.');
      await progressive.flushNow();
      setState(res.state);
      setDraft(res.state?.preview || res.data || null);
      setRewritesLeft(res.state?.rewrites_left ?? null);
      if (res.state?.preview?.theme) setStudioTheme(res.state.preview.theme);
      setProgress(100);
      setLiveNote('');
      await loadPreviewToken();
      pushAi('Your website is ready on the canvas. Tell me what to change — or click any text to edit it.');
      toast.success('Website ready — review it on the canvas.');
    } catch (err) {
      const raw = err.message || '';
      const code = err?.detail?.code || '';
      const friendly =
        code === 'entitlement' || err?.status === 402
          ? // The API already wrote the human sentence (plan name, used/limit);
            // reusing it beats a guess about which quota ran out.
            raw || 'This month\'s AI builds are used up. Upgrade the plan, or edit the draft on the canvas.'
          : /401|api key/i.test(raw)
            ? `The AI provider key is not valid right now. Please contact ${getBrandName()} support.`
            : raw.length > 140
              ? `${raw.slice(0, 140)}…`
              : raw || 'Please try again.';
      pushAi(`I could not finish that build. ${friendly}`);
      toast.error(code === 'entitlement' ? 'AI build limit reached' : 'AI generation failed');
      // Keep the studio exactly where the client left it. Bouncing back to the
      // three questions threw away the draft that is still valid on the canvas.
      if (err?.status !== 402) setStartOver(false);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  /** One section rewrite — cheap, and it never spends a plan build. */
  async function handleRefineSection(intent) {
    if (busy) return;
    if (!state?.can_rewrite) {
      // No `ai_studio` entitlement: point at the canvas instead of a dead button.
      pushAi('AI text rewrites are not on your current plan, but you can edit any text right on the canvas — click it and type.');
      canvasRef.current?.contentWindow?.postMessage({ type: 'eduvia:inline-edit', action: 'toggle-panel' }, '*');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/website/ai/builder/rewrite-section', {
        method: 'POST',
        body: JSON.stringify({ section: intent.section, text: sectionValue(intent.section), tone: intent.tone || '' }),
      });
      setState(res.state);
      setDraft(res.state?.preview || draft);
      setRewritesLeft(res.state?.rewrites_left ?? rewritesLeft);
      progressive.refreshCanvas();
      pushAi('Updated. Check it on the canvas.');
    } catch (err) {
      // 402 = plan entitlement, 403 = locked/forbidden. Either way the client is
      // not stuck: the canvas click-to-edit is the fallback, never a dead button.
      if (err?.status === 402 || err?.status === 403) {
        pushAi(
          err?.status === 402
            ? 'AI text rewrites are not on your plan. Click any text on the canvas and edit it directly — no AI needed.'
            : 'AI rewrites are blocked right now. You can still edit the text directly on the canvas.'
        );
        canvasRef.current?.contentWindow?.postMessage({ type: 'eduvia:inline-edit', action: 'toggle-panel' }, '*');
      } else {
        pushAi(err.message || 'That rewrite did not go through. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  /** A design swap lives in the draft, so it is instant and free. */
  async function applyTheme(key) {
    if (!hasDraft || !key || busy) return;
    snapshotVersion(`Design · ${key}`);
    setStudioTheme(key);
    setDraft((prev) => ({ ...(prev || {}), theme: key }));
    try {
      await apiFetch('/website/ai/builder/draft', {
        method: 'POST',
        body: JSON.stringify({ patch: { theme: key } }),
      });
      progressive.refreshCanvas();
    } catch (err) {
      toast.error(err.message || 'Could not change the design');
    }
  }

  /** Every message in the studio: refine when we can, rebuild only when asked. */
  async function handleSend(message, action = null) {
    if (busy || !state?.enabled || state?.is_locked) return;
    setMessages((prev) => [...prev, { from: 'user', text: message }]);
    if (!hasDraft) {
      // Refuses inside handleBuild with the exact reason when a build is barred —
      // free actions (design swap, section rewrite) must stay usable on a
      // tenant whose monthly builds are spent.
      await handleBuild(message);
      return;
    }
    // A chip already knows what it wants. Running the parser on top of it could
    // pick a different section (or fall through to "I can rewrite...").
    if (action?.kind === 'section' && action.section) {
      await handleRefineSection(action);
      return;
    }
    if (action?.kind === 'theme') {
      const keys = studioThemes.map((t) => String(t.id));
      const next = keys.find((k) => k !== String(draft?.theme || '')) || keys[0];
      if (!next) {
        pushAi('No other design is on your plan. Tap a colour chip above the canvas instead.');
        return;
      }
      await applyTheme(next);
      pushAi(`Switched to the ${next} design. The copy is unchanged.`);
      return;
    }
    const themeKeys = (recommend?.themes || []).map((t) => t.id);
    const intent = parseRefine(message, themeKeys);
    if (intent.kind === 'section') {
      await handleRefineSection(intent);
      return;
    }
    if (intent.kind === 'theme') {
      const key = intent.theme || themeKeys.find((k) => k !== draft?.theme) || '';
      if (!key) {
        pushAi('Which design should I use? Pick one of the colour chips above the canvas.');
        return;
      }
      await applyTheme(key);
      pushAi(`Switched to the ${key} design. The copy is unchanged.`);
      return;
    }
    if (intent.kind === 'rebuild') {
      const plan = state?.plan;
      const meter =
        plan && plan.assigned !== false && !plan.unlimited && plan.limit > 0
          ? `(${Math.max(0, plan.limit - plan.used)} of ${plan.limit} left this month)`
          : '';
      const ok = window.confirm(
        `Rebuilding writes a brand new website and uses one AI build ${meter}. Continue?`
      );
      if (!ok) {
        pushAi('Kept your current draft — nothing was rebuilt.');
        return;
      }
      await handleBuild(messages.map((m) => m.text).join(' ').slice(0, 900));
      return;
    }
    pushAi(
      'I can rewrite one section ("make the hero shorter"), switch the design ("use emerald"), or rebuild the whole site. Click any text on the canvas to edit it yourself.'
    );
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleRestoreVersion(version) {
    if (!version?.draft) return;
    snapshotVersion('Before restore');
    setDraft(version.draft);
    setStudioTheme(version.draft.theme || studioTheme);
    // Write it back too: publish and the canvas both read the server draft, so a
    // restore that only touched React state would silently come back after reload.
    const patch = previewToPatch(version.draft);
    if (patch && Object.keys(patch).length) {
      apiFetch('/website/ai/builder/draft', {
        method: 'POST',
        body: JSON.stringify({ patch }),
      }).catch(() => toast.error('Restored on screen, but saving it failed. Try again.'));
    }
    progressive.refreshCanvas();
    toast.success('Restored that version.');
  }

  async function handlePublish() {
    if (!draft) return;
    setBusy(true);
    try {
      // Publish straight from the stored draft: the canvas may have patched it
      // after this component's `draft` snapshot was taken, and the server copy
      // is the authoritative one (patch endpoint + rewrite-section write there).
      const res = await apiFetch('/website/ai/builder/submit', {
        method: 'POST',
        body: JSON.stringify({ publish: true }),
      });
      setState(res.state);
      setDraft(res.state?.preview || draft);
      setStep('done');
      toast.success('Website published.');
    } catch (err) {
      toast.error(err.message || 'Publish failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestUnlock() {
    setRequesting(true);
    try {
      const res = await apiFetch('/website/ai/builder/request-unlock', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res?.state) setState((prev) => ({ ...(prev || {}), ...res.state }));
      setNotifOpen(false);
      toast.success(res?.message || 'Unlock requested');
    } catch (err) {
      toast.error(err.message || 'Could not send the request');
    } finally {
      setRequesting(false);
    }
  }

  // ── Canvas bridge ─────────────────────────────────────────────────────────
  // The iframe runs the site's own inline editor. Its writes must land in the AI
  // DRAFT (not the live site row), so we translate the site-content path back to
  // a draft key and patch through `/draft`.
  useEffect(() => {
    function reply(payload) {
      canvasRef.current?.contentWindow?.postMessage({ type: 'eduvia:inline-edit', ...payload }, '*');
    }
    function onMessage(event) {
      const msg = event?.data;
      if (!msg || msg.type !== 'eduvia:inline-edit') return;

      if (msg.action === 'ready') {
        reply({ action: 'saved' });
        return;
      }

      if (msg.action === 'update' && msg.key) {
        const key = draftKeyFromPath(msg.key);
        if (!key) {
          // Lists, photos and section structure live in the site JSON, not the
          // AI draft — send them to the full editor rather than faking success.
          reply({ action: 'saved' });
          toast.info('Programme lists and photos are edited in “Edit my website”.');
          return;
        }
        const value = String(msg.value ?? '');
        setDraft((prev) => {
          if (!prev) return prev;
          if (key === 'about_title') return { ...prev, about: { ...(prev.about || {}), title: value } };
          if (key === 'about_description') return { ...prev, about: { ...(prev.about || {}), description: value } };
          if (key === 'principal_message') return { ...prev, about: { ...(prev.about || {}), principal_message: value } };
          if (key === 'admission_notice')
            return { ...prev, admissions: { ...(prev.admissions || {}), admission_notice: value } };
          if (key === 'footer_note') return { ...prev, footer: { ...(prev.footer || {}), note: value } };
          return { ...prev, [key]: value };
        });
        apiFetch('/website/ai/builder/draft', {
          method: 'POST',
          body: JSON.stringify({ patch: { [key]: value } }),
        })
          .then(() => {
            reply({ action: 'saved' });
            // Reload after the edit is closed so the page keeps the new copy.
            window.setTimeout(() => progressive.refreshCanvas(), 700);
          })
          .catch(() => reply({ action: 'error', message: 'Could not save that edit.' }));
        return;
      }

      if (msg.action === 'hide-item' || msg.action === 'record-removal') {
        // Whole rows on the canvas (a programme, a gallery photo, an FAQ) are
        // array entries in the draft, so removing one is a real patch — no need
        // to bounce the client into the full editor.
        const parts = String(msg.path || '').split('.').filter(Boolean);
        const spec = DRAFT_LIST_KEYS[parts[0]];
        const index = Number(parts[1]);
        const [parentKey, childKey] = spec ? spec.path : [];
        const host = parentKey ? draftRef.current?.[parentKey] : null;
        const list = childKey ? host?.[childKey] : host;
        if (spec && Array.isArray(list) && Number.isInteger(index) && list[index] != null) {
          const next = list.filter((_, i) => i !== index);
          setDraft((prev) => {
            if (!prev) return prev;
            if (childKey) return { ...prev, [parentKey]: { ...(prev[parentKey] || {}), [childKey]: next } };
            return { ...prev, [parentKey]: next };
          });
          apiFetch('/website/ai/builder/draft', {
            method: 'POST',
            body: JSON.stringify({ patch: { [spec.patch]: next } }),
          })
            .then(() => {
              reply({ action: 'saved' });
              window.setTimeout(() => progressive.refreshCanvas(), 700);
            })
            .catch(() => reply({ action: 'error', message: 'Could not remove that item.' }));
          return;
        }
        reply({ action: 'saved' });
        toast.info('Hidden elements are managed in “Edit my website”.');
        return;
      }

      if (msg.action === 'restore-item' || msg.action === 'restore-removed' || msg.action === 'restore-all-removed') {
        // The theme's original value lives on the live row, not in the draft:
        // reloading the draft-backed canvas is the honest "put it back".
        reply({ action: 'saved' });
        progressive.refreshCanvas();
        toast.info('Restored from the theme.');
        return;
      }

      if (msg.action === 'ai') {
        const target = Array.isArray(msg.fields) ? msg.fields[0] : null;
        const key = draftKeyFromPath(target?.key);
        if (!key) {
          reply({ action: 'ai-error', message: 'This element is edited in “Edit my website”.' });
          return;
        }
        apiFetch('/website/ai/site-text', {
          method: 'POST',
          body: JSON.stringify({
            fields: [{ ...target, key }],
            mode: msg.mode || 'rewrite',
            section: msg.section || '',
            tone: msg.tone || '',
            instruction: msg.instruction || '',
            category: studioCategory || siteCategory,
          }),
        })
          .then((res) => {
            const values = res?.values && typeof res.values === 'object' ? res.values : {};
            const next = values[key] ?? values[target?.key] ?? '';
            if (!next) throw new Error('AI returned no text. Try again.');
            reply({ action: 'ai-result', requestId: msg.requestId, values: { [target?.key || key]: next } });
            return apiFetch('/website/ai/builder/draft', {
              method: 'POST',
              body: JSON.stringify({ patch: { [key]: next } }),
            }).then(() => {
              window.setTimeout(() => progressive.refreshCanvas(), 900);
            });
          })
          .catch((err) => {
            reply({ action: 'ai-error', requestId: msg.requestId, message: err.message || 'AI request failed' });
          });
        return;
      }

      if (msg.action === 'save-now') {
        progressive.flushNow();
        reply({ action: 'saved' });
      }
    }

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studioCategory, siteCategory, progressive]);

  const themeId = draft?.theme;
  const studioThemes = useMemo(() => {
    const list = (recommend?.themes || []).map((t) => ({ ...t }));
    // `recommend` can be slow or unavailable; the builder state always carries the
    // theme keys this tenant may publish, so the picker is never empty or stale.
    if (!list.length) {
      (state?.themes || []).slice(0, 6).forEach((key) => {
        const found = siteThemeById(key);
        list.push({
          id: key,
          label: found?.label || key,
          hex: found?.hex || '#1e3a8a',
          locked: false,
        });
      });
    }
    if (themeId && !list.some((t) => String(t.id) === String(themeId))) {
      const found = siteThemeById(themeId);
      list.unshift({ id: themeId, label: found?.label || themeId, hex: found?.hex || '#1e3a8a', locked: false });
    }
    return list;
  }, [recommend, themeId, state?.themes]);

  // Chips under the composer. Before a draft they start the first build (brief
  // ideas); after a draft a click must refine what exists, so they carry their
  // intent instead of a phrase the refine parser has to guess.
  const composerChips = hasDraft
    ? refineActions(activeCategory, {
        themeKeys: studioThemes.map((t) => t.id).filter(Boolean),
        copy: categoryCopy,
        allowRewrite: Boolean(state?.can_rewrite),
      })
    : quickPrompts;
  const canvasSrc = useMemo(() => withCanvasParams(previewUrl), [previewUrl]);

  const stepBarStep =
    tab === 'manage' ? manageStep : step === 'done' ? 'review' : busy ? 'content' : 'chat';

  if (school?.role === 'super_admin') {
    return (
      <div className="p-6 max-w-lg text-sm text-slate-600 space-y-2">
        <p className="font-semibold text-slate-900">Same AI builder, per client</p>
        <p>
          Open a client in{' '}
          <Link className="text-brand-700 font-semibold" to="/admin/clients">
            Clients
          </Link>{' '}
          and use <span className="font-semibold">Build with AI</span> — it runs the exact same chat flow and API the
          client sees.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-3 sm:p-5 max-w-6xl mx-auto">
        <PageSkeleton variant="panel" className="p-0" />
      </div>
    );
  }

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto space-y-3 pb-10">
      <div className="rounded-2xl bg-gradient-to-r from-[#111C3A] via-[#1E3A8A] to-[#7C2D12] text-white p-3 sm:p-4 shadow-lg">
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 flex items-center gap-1.5 text-sm sm:text-lg font-black tracking-tight">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0" />
            <span className="truncate">My Website</span>
          </h1>

          <div className="ml-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
            <span
              className={`inline-flex items-center rounded-full border px-2 py-1 text-[9px] sm:text-[10px] font-black uppercase tracking-wide ${
                state?.is_published
                  ? 'bg-emerald-400/20 border-emerald-300/40 text-emerald-200'
                  : 'bg-white/10 border-white/20 text-white/80'
              }`}
            >
              {state?.is_published ? 'Live' : 'Draft'}
            </span>
            <div className="flex items-center rounded-full bg-white/10 border border-white/20 p-0.5">
              {[
                { id: 'manage', label: 'Edit my website', short: 'Edit', icon: Pencil },
                { id: 'ai', label: 'AI Studio', short: 'AI', icon: Sparkles },
                { id: 'request', label: 'Request a design', short: 'Request', icon: Send },
                { id: 'domain', label: 'My domain', short: 'Domain', icon: Globe },
              ].map(({ id, label, short, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  title={
                    id === 'ai'
                      ? 'Describe once — AI writes the whole website'
                      : id === 'request'
                        ? 'Ask the team to build your site in designs #37, #3 or #10'
                        : id === 'domain'
                          ? 'Connect your own domain (Starter plan and above)'
                          : 'Edit your own pages, photos and design'
                  }
                  className={`inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold px-2 sm:px-3 py-1.5 rounded-full transition ${
                    tab === id ? 'bg-white text-[#1E3A8A]' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span className="sm:hidden">{short}</span>
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>

            {tab === 'ai' && !state?.is_locked && quotaText && (
              <span
                title={
                  state?.blocked_reason
                    ? blockedCopy(state)
                    : `Daily safety valve: ${remaining} of ${state?.daily_limit ?? 0}`
                }
                className={`hidden sm:inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-bold ${
                  state?.blocked_reason
                    ? 'bg-amber-400/15 border-amber-300/40 text-amber-200'
                    : 'bg-white/10 border-white/20'
                }`}
              >
                <Zap className="w-3 h-3 text-amber-300" /> {quotaText}
              </span>
            )}

            {tab === 'ai' && state?.is_locked && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-label="Website locked"
                  className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-300/40 px-2 py-1.5 text-[10px] font-bold text-amber-200 hover:bg-amber-400/25"
                >
                  <Lock className="w-3 h-3" />
                  <span className="hidden sm:inline">{state?.unlock_requested_at ? 'Requested' : 'Locked'}</span>
                </button>

                {notifOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Close notification"
                      onClick={() => setNotifOpen(false)}
                      className="fixed inset-0 z-40 cursor-default"
                    />
                    <div className="fixed left-3 right-3 top-16 sm:left-auto sm:right-4 sm:w-72 z-50 rounded-xl bg-white text-slate-800 shadow-2xl border border-slate-200 p-3">
                      <div className="flex items-start gap-2">
                        <Lock className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
                        <p className="text-[11px] leading-snug font-semibold">
                          {state?.unlock_requested_at
                            ? `Unlock requested. ${brandName} support will reopen the builder shortly.`
                            : `Website locked after publishing. Ask ${brandName} to reopen it for a new AI build.`}
                        </p>
                        <button
                          type="button"
                          aria-label="Close"
                          onClick={() => setNotifOpen(false)}
                          className="ml-auto p-0.5 rounded text-slate-400 hover:text-slate-700 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {state?.unlock_requested_at ? (
                        <div className="mt-2 text-[10px] font-bold text-emerald-600">Request pending</div>
                      ) : (
                        <button
                          type="button"
                          onClick={handleRequestUnlock}
                          disabled={requesting}
                          className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1E3A8A] text-white text-[11px] font-bold hover:bg-[#172f6d] disabled:opacity-60"
                        >
                          {requesting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                          Request unlock
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          setTab('manage');
                        }}
                        className="mt-1.5 w-full text-[10px] font-bold text-slate-500 hover:text-slate-800"
                      >
                        Edit details in My Website
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {state?.site_path && state?.is_published && (
              <a
                href={state.site_path}
                target="_blank"
                rel="noreferrer"
                aria-label="View website"
                className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2 py-1.5 text-[10px] font-bold hover:bg-white/20"
              >
                <ExternalLink className="w-3 h-3" />
                <span className="hidden sm:inline">View</span>
              </a>
            )}
          </div>
        </div>

        {tab === 'manage' && (
          <BuilderStepBar
            step={stepBarStep}
            steps={MANAGE_STEPS}
            onNavigate={(id) => setManageStep(id)}
          />
        )}
      </div>

      {!state?.configured && tab === 'ai' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs p-3 flex items-start gap-2">
          <Info className="w-4 h-4 mt-0.5 shrink-0" />
          AI is not configured yet. Ask your {brandName} account manager to add the API key.
        </div>
      )}

      {tab === 'manage' ? (
        <ManageWebsitePanel step={manageStep} onStepChange={setManageStep} onBuildWithAi={() => setTab('ai')} />
      ) : tab === 'request' ? (
        <WebsiteRequestWizard />
      ) : tab === 'domain' ? (
        <WebsiteDomainPanel />
      ) : (
        <div className="space-y-2">
          {step === 'done' && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <p className="min-w-0 flex-1 text-[11px] font-bold text-emerald-900">
                Your website is live. Changes you make now stay a draft until you publish again.
              </p>
              {state?.site_path && (
                <a
                  href={state.site_path}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-emerald-700"
                >
                  <ExternalLink className="w-3 h-3" /> View
                </a>
              )}
              <button
                type="button"
                onClick={() => setTab('manage')}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-emerald-800"
              >
                <Pencil className="w-3 h-3" /> Edit details
              </button>
            </div>
          )}

          <AiStudioShell
            draft={hasDraft ? draft : null}
            hasDraft={hasDraft}
            previewSrc={canvasSrc}
            nonce={progressive.nonce}
            device={device}
            onDeviceChange={setDevice}
            onRefreshCanvas={() => {
              loadPreviewToken();
              progressive.refreshCanvas();
            }}
            onToggleEdit={() =>
              canvasRef.current?.contentWindow?.postMessage(
                { type: 'eduvia:inline-edit', action: 'toggle-panel' },
                '*'
              )
            }
            frameRef={canvasRef}
            onPublish={handlePublish}
            publishing={busy}
            publishLabel={state?.is_published ? 'Update website' : 'Publish website'}
            cannotPublishNote={
              state?.is_locked
                ? 'Locked after publishing — request an unlock above to keep editing this draft.'
                : busy
                  ? 'AI is writing. Publishing is available when it finishes.'
                  : !hasDraft && state?.is_published
                    ? 'This is your live website. Ask AI to build a new version, or edit it in “Edit my website”.'
                    : ''
            }
            themes={studioThemes}
            activeTheme={themeId}
            onThemePick={applyTheme}
            versions={versions}
            onRestoreVersion={handleRestoreVersion}
            rewritesLeft={rewritesLeft}
            locked={Boolean(state?.is_locked)}
            statusNote={
              state?.can_rewrite && state?.rewrites_left != null
                ? `${state.rewrites_left} AI edits left today`
                : 'Design swaps and canvas edits are free'
            }
            emptyStateFull={showStart}
            onNewStart={() => setStartOver(true)}
            emptyState={
              showStart ? (
                <AiStudioStart
                  recommend={recommend}
                  loading={recommendBusy}
                  busy={busy}
                  selectedCategory={studioCategory}
                  selectedTheme={studioTheme}
                  brandName={prefill.school_name || school?.school_name || ''}
                  blockedNote={blockedCopy(state)}
                  onDetect={detectCategory}
                  onPickCategory={(key) => {
                    categoryTouchedRef.current = true;
                    setStudioCategory(key);
                    setStudioTheme('');
                    detectCategory('', key);
                  }}
                  onPickTheme={(key) => setStudioTheme(key)}
                  onStart={(text, opts) => handleBuild(text, opts)}
                />
              ) : null
            }
            composerProps={{
              schoolName: prefill.school_name || school?.school_name,
              entity: siteCopy(activeCategory).entity.toLowerCase(),
              category: activeCategory,
              seed: String(school?.id || school?.slug || ''),
              known: knownDetails,
              messages,
              busy,
              disabled: Boolean(state?.is_locked) || !state?.enabled || (!hasDraft && state?.can_generate === false),
              disabledNote: blockedCopy(state, 'AI building is unavailable right now.'),
              // A build needs the plan meter, not just the daily valve: say which
              // one is short, so "limit reached" always matches the visible chip.
              suggestions: composerChips,
              progress,
              liveNote,
              buildSteps: stageSteps.length ? stageSteps : BUILD_STEPS,
              askLogo,
              showLogoCard,
              logo: { url: logo.url || prefill.logo_url || '', theme: logo.theme },
              logoBusy,
              onLogoUpload: handleLogoUpload,
              onUseExistingLogo: handleUseExistingLogo,
              onSkipLogo: () => setLogoSkipped(true),
              onSend: handleSend,
              onStop: handleStop,
            }}
          />
        </div>
      )}
    </div>
  );
}
