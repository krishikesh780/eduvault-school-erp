import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, ChevronDown, Eye, Loader2, Pencil, Redo2, Undo2, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { INLINE_MSG, isInlineEditContext, setStandaloneEditAllowed } from '../lib/inlineEditor';
import { patchThemeContent, pruneThemeContent } from '../lib/themeContent';
import { findPage, cleanSlug, makePage } from '../lib/sitePages';
import { editorPages } from '../lib/siteEditorPages';
import { applyAiValues, aiFieldBatches, buildPageBlocks, suggestSections } from '../lib/pageBlueprint';
import { brandColorOverride, resolveFontChoice } from '../lib/siteFonts';
import { buildThemePalette } from '../lib/brandTheme';
import { PageSkeleton } from '../components/ui/Loading';
import { scanCoverage, computeScore, clearHighlight, SECTION_SCHEMA, familyOf } from '../lib/themeSchema';
import SchemaCheckPanel from '../components/SchemaCheckPanel';
import WebsiteFontScope from '../components/WebsiteFontScope';
import { emitEditorEvent, onEditorEvent } from '../lib/editorBus';
import GenericThemeView from '../components/themes/GenericThemeView';
import OrchidsThemeView from '../components/themes/OrchidsThemeView';
import DisEdgeThemeView from '../components/themes/DisEdgeThemeView';
import GoenkaThemeView from '../components/themes/GoenkaThemeView';
import { themeNavItems } from '../lib/siteNav';

// Built-in pages every theme family can render (used to open one directly).
const BUILTIN_PAGE_IDS = [
  'home', 'about', 'academics', 'programmes', 'gallery', 'campus',
  'admissions', 'contact', 'notices', 'faq',
];

// Public, login-free preview of a single theme (used by the Design Portfolio).
// Opened from Website Themes → View: a Super Admin gets an "Edit" button here,
// and the page itself owns the write (the theme's own tab), so editing happens
// on the real website and reflects immediately on save.
export default function ThemePreviewPage() {
  const { key, section } = useParams();
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState('');
  const [admin, setAdmin] = useState(false);
  const [authKnown, setAuthKnown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState('');
  // 'idle' | 'saving' | 'saved' — manual Save cross-check state.
  const [saveState, setSaveState] = useState('idle');
  // `dirty` = an edit happened since the last confirmed save.
  const [dirty, setDirty] = useState(false);
  const editSeqRef = useRef(0);
  const saveChainRef = useRef(Promise.resolve());
  // Last value queued per key — drops duplicate writes from a colour drag.
  const lastQueuedRef = useRef(new Map());
  const [editMenu, setEditMenu] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const contentRef = useRef({});
  const siteRootRef = useRef(null);
  // Visual-schema coverage (runtime scan of the rendered theme in edit mode).
  const [schemaReport, setSchemaReport] = useState(null);
  const [schemaScore, setSchemaScore] = useState(null);
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [fixing, setFixing] = useState(false);
  // Undo / redo stacks hold whole-document snapshots (WordPress-style history).
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const HISTORY_MAX = 60;
  const broadcastHistory = () => {
    setHist({ undo: undoRef.current.length, redo: redoRef.current.length });
    window.postMessage(
      { type: INLINE_MSG, action: 'history', undo: undoRef.current.length, redo: redoRef.current.length },
      '*'
    );
  };
  const pushHistory = (snapshot) => {
    if (!snapshot || !Object.keys(snapshot).length) return;
    undoRef.current.push(snapshot);
    if (undoRef.current.length > HISTORY_MAX) undoRef.current.shift();
    redoRef.current = [];
    broadcastHistory();
  };
  const stepHistory = async (dir) => {
    const from = dir === 'undo' ? undoRef.current : redoRef.current;
    const to = dir === 'undo' ? redoRef.current : undoRef.current;
    if (!from.length || !themeId) return;
    const target = from.pop();
    to.push(contentRef.current);
    setSaving(true);
    try {
      const res = await apiFetch(`/website/admin/themes/${themeId}`, {
        method: 'PUT',
        body: JSON.stringify({ content: target }),
      });
      const stored = res?.theme?.content && typeof res.theme.content === 'object' ? res.theme.content : target;
      contentRef.current = stored;
      applyContent(stored);
      setSavedAt(new Date().toLocaleTimeString());
      setDirty(false);
      setSaveState('saved');
      window.postMessage({ type: INLINE_MSG, action: 'saved' }, '*');
    } catch {
      from.push(target);
      to.pop();
    } finally {
      setSaving(false);
      broadcastHistory();
    }
  };
  const requestEdit = useMemo(
    () => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('edit') === '1' : false),
    []
  );
  const themeId = payload?.theme?.id || null;

  useEffect(() => {
    let alive = true;
    setPayload(null);
    setError('');
    // Theme keys are flat (`agency-electric`). A link may arrive as
    // `/theme-preview/agency/electric`, so fall back to joining the two
    // segments before declaring the theme missing.
    const primary = String(key || '');
    const joined = section ? `${primary}-${section}` : '';
    // The public sample is the canonical payload, but it only knows the
    // catalogue. A draft/off theme (or a link saved before a rename) is looked up
    // through the admin route so the builder opens instead of dead-ending.
    const load = (id) =>
      apiFetch(`/public/theme-samples/${encodeURIComponent(id)}`).catch(() =>
        apiFetch(`/website/admin/themes/by-key/${encodeURIComponent(id)}`)
      );
    load(primary)
      .catch((err) => (joined ? load(joined) : Promise.reject(err)))
      .then((res) => {
        if (alive) setPayload(res);
      })
      .catch((err) => {
        if (alive) setError(err.message || 'Theme not found');
      });
    return () => {
      alive = false;
    };
  }, [key, section]);

  // Only a Super Admin may edit a theme template. Cheap check, and the save
  // endpoint enforces the same rule on the server.
  useEffect(() => {
    let alive = true;
    apiFetch('/auth/me')
      .then((me) => {
        if (!alive) return;
        const isAdmin =
          me?.role === 'super_admin' ||
          (Array.isArray(me?.permission_codes) &&
            (me.permission_codes.includes('platform.tenants.manage') ||
              me.permission_codes.includes('platform.websites.manage')));
        setAdmin(isAdmin);
        setStandaloneEditAllowed(isAdmin);
      })
      .catch(() => {
        if (alive) setStandaloneEditAllowed(false);
      })
      .finally(() => {
        if (alive) setAuthKnown(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // An unauthorised `?edit=1` visitor just sees the normal website.
  useEffect(() => {
    if (!authKnown || admin) return;
    if (new URLSearchParams(window.location.search).get('edit') !== '1') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('edit');
    window.history.replaceState({}, '', url.toString());
  }, [authKnown, admin]);

  const w = payload?.website;
  useEffect(() => {
    contentRef.current = w?.theme_content && typeof w.theme_content === 'object' ? w.theme_content : {};
  }, [w]);

  // --- Visual-schema coverage (runtime DOM scan, edit mode only) ---
  const rescanSchema = React.useCallback(() => {
    const root = siteRootRef.current || document.querySelector('[data-site-root]');
    if (!root) return;
    const design = w?.theme_design || {};
    const report = scanCoverage(root, design);
    setSchemaReport(report);
    setSchemaScore(computeScore(report).score);
  }, [w]);

  useEffect(() => {
    if (!isInlineEditContext()) return undefined;
    // Settle scans: fonts, lazy images and the editor's own wrappers arrive
    // after the first paint, so scan a few times instead of once. Without this
    // a finished page could display e.g. 98% forever.
    const settle = [250, 900, 1800, 3000].map((ms) => setTimeout(rescanSchema, ms));
    const onLoad = () => rescanSchema();
    window.addEventListener('load', onLoad);
    // Re-scan whenever the editor mutates the DOM (add/remove, reorder, save).
    const root = siteRootRef.current;
    let debounce = null;
    const observer = root
      ? new MutationObserver(() => {
          clearTimeout(debounce);
          debounce = setTimeout(rescanSchema, 400);
        })
      : null;
    if (observer && root) observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      settle.forEach((id) => clearTimeout(id));
      clearTimeout(debounce);
      window.removeEventListener('load', onLoad);
      if (observer) observer.disconnect();
    };
  }, [rescanSchema, w, authKnown, admin]);

  // Theme-list "Verify" deep link: /theme-preview/<key>?edit=1&verify=1 opens
  // the schema panel automatically (and clears the flag from the URL).
  useEffect(() => {
    if (!authKnown || !admin) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('edit') !== '1' || params.get('verify') !== '1') return;
    setSchemaOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.delete('verify');
    window.history.replaceState({}, '', url.toString());
  }, [authKnown, admin]);

  // Save one edited element / list / section, then reflect it without a reload.
  const applyContent = (nextContent) => {
    setPayload((prev) => {
      if (!prev?.website) return prev;
      return { ...prev, website: { ...prev.website, theme_content: nextContent } };
    });
  };
  const persistDocument = async (patched) => {
    if (!themeId) throw new Error('Theme is not editable.');
    const next = pruneThemeContent(patched);
    pushHistory(contentRef.current);
    setSaving(true);
    // A new auto-saved change makes the manual "Saved" badge stale again.
    setSaveState((v) => (v === 'saved' ? 'idle' : v));
    try {
      const res = await apiFetch(`/website/admin/themes/${themeId}`, {
        method: 'PUT',
        body: JSON.stringify({ content: next }),
      });
      const stored = res?.theme?.content && typeof res.theme.content === 'object' ? res.theme.content : next;
      contentRef.current = stored;
      applyContent(stored);
      setSavedAt(new Date().toLocaleTimeString());
      // Auto-save is silent: the pill stays on "Save" until the client verifies it.
      window.postMessage({ type: INLINE_MSG, action: 'saved' }, '*');
      return stored;
    } finally {
      setSaving(false);
    }
  };
  const persistNow = (key2, value) => persistDocument(patchThemeContent(contentRef.current, key2, value));
  // Auto-save stays the default, but writes are queued so they always land in
  // order — that is what makes the manual Save check trustworthy. Identical
  // values are dropped: a colour drag used to fire dozens of writes.
  const persist = (key2, value) => {
    let stamp = '';
    try {
      stamp = JSON.stringify(value);
    } catch {
      stamp = String(value);
    }
    if (lastQueuedRef.current.get(key2) === stamp) return Promise.resolve();
    lastQueuedRef.current.set(key2, stamp);
    const run = saveChainRef.current.then(() => persistNow(key2, value));
    saveChainRef.current = run.then(() => {}, () => {});
    return run;
  };
  // Manual Save = flush every queued write, write the whole document once more,
  // then compare what the server stored with what we have on screen.
  const saveAndVerify = async () => {
    if (!themeId) throw new Error('Theme is not editable.');
    setSaveState('saving');
    setSaving(true);
    try {
      await saveChainRef.current;
      const local = pruneThemeContent(contentRef.current || {});
      const res = await apiFetch(`/website/admin/themes/${themeId}`, {
        method: 'PUT',
        body: JSON.stringify({ content: local }),
      });
      const stored = res?.theme?.content && typeof res.theme.content === 'object' ? res.theme.content : local;
      const ok = JSON.stringify(pruneThemeContent(stored)) === JSON.stringify(local);
      contentRef.current = stored;
      applyContent(stored);
      const at = new Date().toLocaleTimeString();
      setSavedAt(at);
      setDirty(false);
      setSaveState('saved');
      return { ok, at };
    } catch (err) {
      setSaveState('idle');
      throw err;
    } finally {
      setSaving(false);
    }
  };

  // Button entry point (standalone pill + the inline editor's Save): same routine.
  const runManualSave = async () => {
    try {
      await saveAndVerify();
    } catch {
      setSaveState('idle');
    }
  };

  // The inline editor talks to the parent console; only when this page IS the top
  // window (opened from Website Themes → View → Edit) does it own the write.
  const navigate = useNavigate();
  const standaloneEditor = isInlineEditContext() && typeof window !== 'undefined' && window.self === window.top;

  // Verify the current coverage against the server; 100% stamps `verified`.
  const verifySchema = async () => {
    if (!themeId) throw new Error('Theme is not editable.');
    setVerifying(true);
    try {
      const root = siteRootRef.current || document.querySelector('[data-site-root]');
      const report = scanCoverage(root, w?.theme_design || {});
      const score = computeScore(report).score;
      const res = await apiFetch(`/website/admin/themes/${themeId}/schema-check`, {
        method: 'PUT',
        body: JSON.stringify({
          score,
          sections: Object.keys(report.sections || {}).reduce((acc, k) => {
            const b = report.sections[k];
            acc[k] = { rendered: b.rendered, editable: b.editable, total: b.total };
            return acc;
          }, {}),
          non_editable: (report.nonEditable || []).map((m) => ({ section: m.section, label: m.label })),
        }),
      });
      const t = res?.theme || {};
      setPayload((prev) => (prev?.theme ? { ...prev, theme: { ...prev.theme, schema_score: t.schema_score, schema_status: t.schema_status, schema_checked_at: t.schema_checked_at } } : prev));
      setSchemaReport(report);
      setSchemaScore(score);
      return { score, status: t.schema_status };
    } finally {
      setVerifying(false);
    }
  };

  // "Fix with AI": gather the failing sections from the latest scan, ask the
  // backend to regenerate their schema copy, then re-render + re-scan + verify.
  const fixWithAi = async () => {
    if (!themeId) throw new Error('Theme is not editable.');
    setFixing(true);
    try {
      const root = siteRootRef.current || document.querySelector('[data-site-root]');
      const report = scanCoverage(root, w?.theme_design || {});
      const misses = (report.nonEditable || []).map((m) => m.section).filter(Boolean);
      const sections = [...new Set(misses.map(familyOf))].filter((id) => SECTION_SCHEMA[id] && SECTION_SCHEMA[id].textKeys.length);
      if (!sections.length) {
        // Nothing failing → nothing to fix; just re-verify.
        return await verifySchema();
      }
      const res = await apiFetch(`/website/admin/themes/${themeId}/schema-fix`, {
        method: 'POST',
        body: JSON.stringify({ sections, category: payload?.theme?.category || 'school' }),
      });
      const stored = res?.theme?.content && typeof res.theme.content === 'object' ? res.theme.content : contentRef.current;
      contentRef.current = stored;
      applyContent(stored);
      setSavedAt(new Date().toLocaleTimeString());
      setDirty(false);
      setSaveState('saved');
      // Wait for the re-render, then re-scan and stamp verification if 100%.
      await new Promise((r) => setTimeout(r, 350));
      rescanSchema();
      await verifySchema();
    } catch (err) {
      throw err;
    } finally {
      setFixing(false);
    }
  };

  // Auto-stamp: when the live scan reaches 100% and the stored status isn't
  // `verified` yet, persist it once — so the Themes dashboard shows the real
  // score without needing a manual "Verify & Save" click.
  const schemaAutoVerifiedRef = useRef(false);
  useEffect(() => {
    schemaAutoVerifiedRef.current = false;
  }, [payload?.theme?.key]);
  useEffect(() => {
    if (!standaloneEditor || !themeId) return;
    if (schemaScore !== 100) return;
    if (payload?.theme?.schema_status === 'verified') return;
    if (schemaAutoVerifiedRef.current) return;
    schemaAutoVerifiedRef.current = true;
    verifySchema().catch(() => {});
  }, [standaloneEditor, themeId, schemaScore, payload?.theme?.schema_status]);

  // A page created from the editor opens itself (client-side, no reload).
  useEffect(() => {
    return onEditorEvent((name, detail) => {
      const nextSlug = String(detail?.slug || '').trim();
      if (name !== 'goto-page' || !nextSlug) return;
      const base = payload?.theme?.key || key || '';
      navigate(`/theme-preview/${encodeURIComponent(base)}/${nextSlug}?edit=1`);
    });
  }, [payload, key, navigate]);

  // School tenants may not hold the platform permission used by the admin theme
  // endpoint, so AI calls fall back to the tenant-scoped endpoint (same payload).
  const aiText = async (payload) => {
    try {
      return await apiFetch(`/website/admin/themes/${themeId}/ai-text`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (err?.status !== 401 && err?.status !== 403) throw err;
      return apiFetch('/website/ai/site-text', { method: 'POST', body: JSON.stringify(payload) });
    }
  };

  useEffect(() => {
    if (!standaloneEditor) return undefined;
    let alive = true;
    const reply = (payload2) =>
      window.postMessage({ type: INLINE_MSG, ...payload2 }, '*');

    async function onMessage(event) {
      const msg = event.data;
      if (!msg || msg.type !== INLINE_MSG) return;
      if (event.source && event.source !== window) return;
      if (msg.action === 'ready') {
        broadcastHistory();
        return;
      }
      if (msg.action === 'undo' || msg.action === 'redo') {
        await stepHistory(msg.action);
        return;
      }
      const answer = (payload2) => reply({ requestId: msg.requestId, ...payload2 });

      // Manual Save: flush the auto-save queue, rewrite, then verify the stored copy.
      if (msg.action === 'save-now') {
        try {
          const r = await saveAndVerify();
          reply({ action: 'save-verified', at: r.at, ok: r.ok });
        } catch (err) {
          setSaveState('idle');
          reply({ action: 'error', message: err.message || 'Could not save' });
        }
        return;
      }

      if (msg.action === 'ai') {
        try {
          const res = await aiText({
            fields: Array.isArray(msg.fields) ? msg.fields : [],
            mode: msg.mode || 'rewrite',
            section: msg.section || '',
            tone: msg.tone || '',
            instruction: msg.instruction || '',
            category: payload?.theme?.category || 'school',
          });
          if (!alive) return;
          const values = res?.values && typeof res.values === 'object' ? res.values : {};
          if (!Object.keys(values).length) throw new Error('AI returned no text. Try again.');
          if (msg.mode === 'fill') {
            // Whole-section fill saves in one go, then the page re-renders.
            let next = contentRef.current;
            Object.entries(values).forEach(([k, v]) => {
              next = patchThemeContent(next, k, v);
            });
            const pruned = pruneThemeContent(next);
            setSaving(true);
            let stored = pruned;
            try {
              const r = await apiFetch(`/website/admin/themes/${themeId}`, {
                method: 'PUT',
                body: JSON.stringify({ content: pruned }),
              });
              stored = r?.theme?.content && typeof r.theme.content === 'object' ? r.theme.content : pruned;
            } finally {
              setSaving(false);
            }
            if (!alive) return;
            contentRef.current = stored;
            applyContent(stored);
            setSavedAt(new Date().toLocaleTimeString());
            setDirty(false);
            setSaveState('saved');
            answer({ action: 'ai-result', values });
          } else {
            answer({ action: 'ai-result', values });
          }
        } catch (err) {
          const raw = err?.message;
          const note =
            typeof raw === 'string' ? raw : 'AI request failed. Please try again.';
          answer({ action: 'ai-error', message: note });
        }
        return;
      }

      if (msg.action === 'open-page') {
        // In-frame page chips post an `id` (and a slug when the page is a real
        // URL). Anchors scroll, route pages navigate — both stay in edit mode.
        if (msg.id || msg.slug) {
          openEditorPage(msg.id || msg.slug);
          return;
        }
        const slug = String(msg.slug || '').trim();
        if (slug) {
          const base = payload?.theme?.key || key || '';
          navigate(`/theme-preview/${encodeURIComponent(base)}/${slug}?edit=1`);
        }
        return;
      }

      if (msg.action === 'pages-get') {
        reply({ action: 'pages-result', pages: Array.isArray(contentRef.current?.pages) ? contentRef.current.pages : [] });
        return;
      }

      if (msg.action === 'page-add') {
        try {
          const rows = Array.isArray(contentRef.current?.pages) ? contentRef.current.pages : [];
          const label = String(msg.label || '').trim().slice(0, 60);
          const slug = cleanSlug(msg.slug) || cleanSlug(label);
          if (!label || !slug) throw new Error('Page name is required.');
          if (rows.some((p) => cleanSlug(p?.slug) === slug)) throw new Error(`/${slug} is already used by another page.`);
          let draft = makePage(label, slug, rows.length);
          // Same blueprint as the client studio: the page ships with the sections
          // the client ticked, and the AI writes each of them.
          const kinds = Array.isArray(msg.sections) && msg.sections.length ? msg.sections : suggestSections(label);
          const category = payload?.theme?.category || 'school';
          const blocks = buildPageBlocks(kinds, category);
          draft = { ...draft, title: label, body: '', blocks };
          let note = `Page /${slug} added with ${blocks.length} sections — click any text to edit it.`;
          if (msg.ai) {
            try {
              let written = blocks;
              for (const batch of aiFieldBatches(blocks, label)) {
                const res = await aiText({
                  mode: 'generate',
                  section: label,
                  tone: msg.tone || 'professional',
                  instruction: `Write the ${kinds.length} sections of the “${label}” page for this website. ${
                    String(msg.brief || '').slice(0, 400) || ''
                  } Keep every line short and specific to ${label}.`,
                  fields: batch,
                  category,
                });
                const values = res?.values && typeof res.values === 'object' ? res.values : {};
                written = applyAiValues(written, values);
              }
              draft = { ...draft, blocks: written };
              note = `Page /${slug} written with AI — ${written.length} sections ready to review.`;
            } catch (err) {
              note = `Page /${slug} added with ${blocks.length} empty sections — AI text failed: ${err.message || 'try again'}`;
            }
          }
          const next = pruneThemeContent(
            patchThemeContent(contentRef.current, 'theme_controls.pages', [...rows, draft])
          );
          setSaving(true);
          let stored = next;
          try {
            const r = await apiFetch(`/website/admin/themes/${themeId}`, {
              method: 'PUT',
              body: JSON.stringify({ content: next }),
            });
            stored = r?.theme?.content && typeof r.theme.content === 'object' ? r.theme.content : next;
          } finally {
            setSaving(false);
          }
          if (!alive) return;
          contentRef.current = stored;
          applyContent(stored);
          setSavedAt(new Date().toLocaleTimeString());
          setDirty(false);
          setSaveState('saved');
          reply({ action: 'pages-result', pages: Array.isArray(stored.pages) ? stored.pages : [], note });
        } catch (err) {
          window.postMessage({ type: INLINE_MSG, action: 'error', message: err.message || 'Could not add the page' }, '*');
        }
        return;
      }

      if (msg.action === 'page-remove') {
        try {
          const rows = Array.isArray(contentRef.current?.pages) ? contentRef.current.pages : [];
          const next = pruneThemeContent(
            patchThemeContent(contentRef.current, 'theme_controls.pages', rows.filter((p) => p?.id !== msg.id))
          );
          setSaving(true);
          let stored = next;
          try {
            const r = await apiFetch(`/website/admin/themes/${themeId}`, {
              method: 'PUT',
              body: JSON.stringify({ content: next }),
            });
            stored = r?.theme?.content && typeof r.theme.content === 'object' ? r.theme.content : next;
          } finally {
            setSaving(false);
          }
          if (!alive) return;
          contentRef.current = stored;
          applyContent(stored);
          setSavedAt(new Date().toLocaleTimeString());
          setDirty(false);
          setSaveState('saved');
          reply({ action: 'pages-result', pages: Array.isArray(stored.pages) ? stored.pages : [] });
        } catch (err) {
          window.postMessage({ type: INLINE_MSG, action: 'error', message: err.message || 'Could not remove the page' }, '*');
        }
        return;
      }

      // Schema bridge: an outer admin page (theme list) can trigger a scan and
      // read the result, or ask this page to verify + save the score.
      if (msg.action === 'schema-run') {
        const root = siteRootRef.current || document.querySelector('[data-site-root]');
        const report = scanCoverage(root, w?.theme_design || {});
        const score = computeScore(report).score;
        setSchemaReport(report);
        setSchemaScore(score);
        reply({ action: 'schema-result', score, total: report.textTotal + report.imgTotal, editable: report.textEditable + report.imgEditable, sections: report.sections, nonEditable: report.nonEditable });
        return;
      }
      if (msg.action === 'schema-verify') {
        try {
          const r = await verifySchema();
          reply({ action: 'schema-result', score: r.score, status: r.status });
        } catch (err) {
          reply({ action: 'error', message: err.message || 'Schema check failed' });
        }
        return;
      }

      const isUpdate = msg.action === 'update';
      const isFile = msg.action === 'image-file' && msg.file;
      const isPhotos = msg.action === 'photo-add' && Array.isArray(msg.files) && msg.files.length;
      if (!isUpdate && !isFile && !isPhotos) return;
      if (isPhotos) {
        // WordPress-style "+" on the gallery: upload every file, append the rows.
        const added = [];
        setDirty(true);
        setSaving(true);
        try {
          for (const file of msg.files.slice(0, 15)) {
            const fd = new FormData();
            fd.append('file', file);
            const up = await apiFetch('/media/gallery-photo', { method: 'POST', body: fd });
            if (up?.url) added.push({ url: up.url, caption: '' });
          }
          if (!added.length) throw new Error('No photo could be uploaded.');
          const path = String(msg.key || 'photos');
          const cur = contentRef.current || {};
          const rows = Array.isArray(cur[path]) ? cur[path] : [];
          await persist(path, [...rows, ...added]);
          reply({ action: 'photos-added', count: added.length });
        } catch (err) {
          reply({ action: 'error', message: err.message || 'Photo upload failed' });
        } finally {
          setSaving(false);
        }
        return;
      }
      editSeqRef.current += 1;
      setDirty(true);
      try {
        let value = msg.value;
        if (isFile) {
          const fd = new FormData();
          fd.append('file', msg.file);
          const up = await apiFetch('/media/website-image', { method: 'POST', body: fd });
          value = up.url;
        }
        if (Array.isArray(msg.hidden)) {
          // The row array and the renumbered hidden paths are one document, so
          // they are written together — never as two racing PUTs.
          const patched = patchThemeContent(contentRef.current || {}, msg.key, value);
          const withHidden = patchThemeContent(patched, 'theme_controls.hidden_items', msg.hidden);
          const run = saveChainRef.current.then(() => persistDocument(withHidden));
          saveChainRef.current = run.then(() => {}, () => {});
          await run;
        } else {
          await persist(msg.key, value);
        }
      } catch (err) {
        window.postMessage({ type: INLINE_MSG, action: 'error', message: err.message || 'Could not save' }, '*');
      }
    }

    window.addEventListener('message', onMessage);
    return () => {
      alive = false;
      window.removeEventListener('message', onMessage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeId, payload?.theme?.category, standaloneEditor]);

  // Super Admin Visual Editor saves theme text/image overrides inside the theme's
  // own `content` JSON (content.texts / content.labels / content.images). Feed them
  // back into the renderer exactly like a client's `theme_controls`, so one editor
  // logic drives both a live site and a theme template.
  const view = useMemo(() => {
    if (!w) return w;
    const c = w.theme_content && typeof w.theme_content === 'object' ? w.theme_content : {};
    const pick = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    const contactRoot = {};
    ['phone', 'email', 'address', 'city', 'school_hours', 'google_maps_url'].forEach((k) => {
      if (typeof c[k] === 'string' && c[k].trim()) contactRoot[k] = c[k];
    });
    return {
      ...w,
      ...contactRoot,
      theme_content: {
        ...c,
        ...(Array.isArray(c.nav) ? { nav: c.nav.filter((row) => typeof row === 'string') } : {}),
      },
      theme_images: pick(c.images),
      // Uploaded gallery rows win over the sample's empty lists.
      photos: Array.isArray(c.photos) ? c.photos : w.photos,
      videos: Array.isArray(c.videos) ? c.videos : w.videos,
      theme_controls: {
        ...pick(w.theme_controls),
        texts: pick(c.texts),
        labels: pick(c.labels),
        lists: pick(c.lists),
        icons: pick(c.icons),
        section_style: pick(c.section_style),
        field_styles: pick(c.field_styles),
        blocks: Array.isArray(c.blocks) ? c.blocks : [],
        pages: Array.isArray(c.pages) ? c.pages : [],
        // Repeatable groups the theme owns outside its content arrays (stats,
        // highlights, FAQs on the legacy designs). Same shape a live site stores.
        collections: pick(c.collections),
        // Photos the client deleted from the theme's own gallery grid.
        hidden_tiles: Array.isArray(c.hidden_tiles) ? c.hidden_tiles : [],
        hidden_gallery: Array.isArray(c.hidden_gallery) ? c.hidden_gallery : [],
        // Elements the client hid — a whole-row path is skipped by the renderer.
        hidden_items: Array.isArray(c.hidden_items) ? c.hidden_items.map(String) : [],
        // Section show/hide toggles (the announcement bar lives here).
        sections: pick(c.sections),
        // Client design overrides: brand colour + typography (content is authoritative).
        brand_color:
          typeof c.brand_color === 'string'
            ? c.brand_color
            : Object.keys(c).length
              ? ''
              : pick(w.theme_controls).brand_color || '',
        font: c.font && typeof c.font === 'object' ? c.font : Object.keys(c).length ? undefined : pick(w.theme_controls).font,
        // Custom menu links are objects; `content.nav` is the theme's own label
        // list and must stay strings.
        nav: Array.isArray(c.custom_nav)
          ? c.custom_nav
          : Array.isArray(c.nav) && c.nav.some((row) => row && typeof row === 'object')
            ? c.nav.filter((row) => row && typeof row === 'object')
            : pick(w.theme_controls).nav || [],
      },
    };
  }, [w]);
  const pal = useMemo(() => {
    const hex = brandColorOverride(view?.theme_controls) || w?.theme_swatch || '#1e3a8a';
    try {
      return buildThemePalette(hex);
    } catch {
      return { s600: hex, s700: hex, hex };
    }
  }, [w, view]);
  const siteSwatch = pal?.hex || w?.theme_swatch;
  const fontChoice = resolveFontChoice(view || w);
  // The real theme key, even when a link arrives as `/theme-preview/cat/variant`.
  const themeKey = payload?.theme?.key || key || '';
  const viewBase = `/theme-preview/${encodeURIComponent(themeKey)}`;

  // Category-aware nav: the theme's own labels mapped onto its rendered sections
  // (same helper the live client site uses, so preview and live never drift).
  const editActive = isInlineEditContext();
  const navItems = useMemo(() => {
    const rows =
      themeNavItems(
        w?.theme_content,
        '',
        '',
        w?.theme_design,
        viewBase,
        w,
        view?.theme_controls || w?.theme_controls,
        'school'
      ) || undefined;
    // Inside the builder every navbar link must stay in edit mode, exactly like
    // the client's Edit Theme tab. Losing `?edit=1` would drop the toolbars.
    if (!rows || !editActive) return rows;
    const withEdit = (to) => {
      const raw = String(to || '');
      if (!raw || raw.startsWith('?')) return raw;
      const [path, hash = ''] = raw.split('#');
      const joiner = path.includes('?') ? '&' : '?';
      return `${path}${joiner}edit=1${hash ? `#${hash}` : ''}`;
    };
    return rows.map((row) => ({ ...row, to: withEdit(row.to) }));
  }, [w, view, viewBase, editActive]);

  // Client-added page opened from this theme's own navbar.
  const themeControls = view?.theme_controls || w?.theme_controls;
  const matchedPage = section ? findPage(themeControls, section) : null;
  const customPage = matchedPage || null;
  // A built-in page can be previewed too (`/theme-preview/<key>/about`), so the
  // Super Admin reviews and edits every page a client can edit — not just Home.
  const previewPage =
    !customPage && section && BUILTIN_PAGE_IDS.includes(String(section).toLowerCase())
      ? String(section).toLowerCase()
      : 'home';

  // Same page registry the client's Edit Theme uses: anchors scroll, real pages
  // route. Built from the navbar this theme renders — never a hardcoded list.
  const editorPageList = useMemo(
    () => editorPages({ navLinks: navItems || [], controls: themeControls || {} }),
    [navItems, themeControls]
  );
  const editorPagesRef = useRef(editorPageList);
  editorPagesRef.current = editorPageList;
  const [currentPage, setCurrentPage] = useState('home');

  const openEditorPage = (idOrSlug) => {
    const raw = String(idOrSlug || '').toLowerCase();
    if (!raw) return;
    const rows = editorPagesRef.current || [];
    const row =
      rows.find((p) => String(p.id).toLowerCase() === raw) ||
      rows.find((p) => String(p.section).toLowerCase() === raw);
    if (!row) return;
    const base = payload?.theme?.key || key || '';
    // An anchor is a section of the single-page theme: scroll when it is already
    // rendered, otherwise route back to Home and let the hash land there.
    if (row.mode === 'anchor' && row.section) {
      setCurrentPage(row.id);
      const onHome = !customPage && previewPage === 'home';
      if (onHome && document.getElementById(row.section)) {
        document.getElementById(row.section).scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        navigate(`/theme-preview/${encodeURIComponent(base)}?edit=1#${row.section}`);
      }
      return;
    }
    const seg = row.section || row.id;
    navigate(`/theme-preview/${encodeURIComponent(base)}/${encodeURIComponent(seg)}?edit=1`);
  };

  // Deep link to a section (`?edit=1#pricing`): scroll as soon as it renders.
  useEffect(() => {
    const hash = String((typeof window !== 'undefined' && window.location.hash) || '').replace('#', '');
    if (!hash) return undefined;
    let tries = 0;
    const timer = window.setInterval(() => {
      const el = document.getElementById(hash);
      tries += 1;
      if (el) {
        window.clearInterval(timer);
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setCurrentPage(hash);
      } else if (tries > 40) {
        window.clearInterval(timer);
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [key, section]);

  // Publish the page registry for the in-frame panel (chips + "Pages on your
  // site"), the same contract PublicSchoolWebsitePage uses on a live site.
  useEffect(() => {
    if (!editActive) return undefined;
    // Section anchors only exist while Home is on screen. On any other page the
    // chip must come back through the host (which routes Home first), otherwise
    // it would scroll a section that is not rendered.
    const onHome = !customPage && previewPage === 'home';
    document.body.dataset.sitePage = currentPage || 'home';
    document.body.dataset.sitePages = JSON.stringify(
      editorPageList.map((row) => ({
        id: row.id,
        label: row.label,
        section: row.section,
        anchor: onHome && row.mode === 'anchor' ? row.section : '',
        href: row.to,
        hidden: row.hidden,
      }))
    );
    try {
      window.dispatchEvent(new CustomEvent('site:page-changed', { detail: { page: currentPage || 'home' } }));
    } catch {
      /* no window */
    }
    return undefined;
  }, [editActive, currentPage, editorPageList, customPage, previewPage]);

  // The in-frame chips ask for a page — route/scroll here, exactly like a navbar
  // click, so the panel keeps its draft and undo history.
  useEffect(() => {
    if (!editActive) return undefined;
    const onOpenPage = (event) => {
      const wanted = String(event?.detail?.page || '').trim();
      if (wanted) openEditorPage(wanted);
    };
    window.addEventListener('site:open-page', onOpenPage);
    return () => window.removeEventListener('site:open-page', onOpenPage);
  }, [editActive, editorPageList]);

  useEffect(() => {
    setCurrentPage(customPage?.id || previewPage || 'home');
  }, [customPage?.id, previewPage]);

  const [admInquiry, setAdmInquiry] = useState({ name: '', phone: '', email: '', message: '' });
  const [contact, setContact] = useState({ name: '', phone: '', email: '', message: '' });
  const [admForm, setAdmForm] = useState({ name: '', phone: '' });

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-2 bg-white px-6 text-center text-sm text-slate-500">
        <p className="text-base font-bold text-slate-700">This theme is not in the catalogue.</p>
        <p className="max-w-md">
          “{themeKey || key}” was renamed, disabled or deleted — a saved editor link stops working
          when that happens. Pick a theme from Themes &amp; Templates to keep editing.
        </p>
        <Link to="/admin/themes" className="mt-1 text-[#EE6330] font-semibold">
          Back to Themes &amp; Templates
        </Link>
      </div>
    );
  }

  if (!w || !authKnown) {
    return <PageSkeleton variant="site" />;
  }

  // Render the exact same view a live client gets for this theme family, so the
  // Super Admin edits the real markup (not an approximation). AI/themed specs win.
  const designSpec = w.theme_design || {};
  const hasSpec = Array.isArray(designSpec.sections) && designSpec.sections.length > 0;
  const family = String(w.theme_layout || w.theme_color || key || '').toLowerCase();
  const ThemeView = hasSpec
    ? GenericThemeView
    : family === 'crimson'
      ? OrchidsThemeView
      : family === 'royal'
        ? DisEdgeThemeView
        : family === 'indigo'
          ? GoenkaThemeView
          : GenericThemeView;

  const editing = isInlineEditContext();
  const viewHref = `${viewBase}${section ? `/${encodeURIComponent(section)}` : ''}`;
  const editHref = `${viewHref}?edit=1`;

  return (
    <div className="min-h-screen bg-white">
      {/* Super Admin: switch between the live website and inline editing */}
      {admin && !editing && (
        <div
          className="fixed bottom-4 right-4 z-50 flex items-center gap-1 rounded-full bg-[#EE6330] p-1 shadow-xl"
          onMouseLeave={() => setEditMenu(false)}
        >
          <a
            href={editHref}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-black/10 whitespace-nowrap"
          >
            <Pencil className="w-3.5 h-3.5" /> Edit
          </a>
          {editMenu && (
            <>
              <span className="h-4 w-px bg-white/30" />
              <Link
                to="/admin/themes"
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white/90 hover:bg-black/10 whitespace-nowrap"
              >
                <ArrowLeft className="w-3 h-3" /> Themes
              </Link>
            </>
          )}
          <button
            type="button"
            onClick={() => setEditMenu((v) => !v)}
            title="More actions"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/80 hover:bg-black/10"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {standaloneEditor && (
        <div
          data-edit-panel="1"
          className="fixed top-3 right-3 z-[10002] flex items-center gap-1 rounded-full bg-[#0f172a]/95 p-1 shadow-xl"
          onMouseLeave={() => setEditMenu(false)}
        >
          <button
            type="button"
            onClick={() => { emitEditorEvent('toggle-panel'); setPanelOpen((v) => !v); }}
            title={panelOpen ? 'Close the elements panel' : 'Open the elements panel'}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white ${
              panelOpen ? 'bg-[#EE6330]' : 'hover:bg-white/10'
            }`}
          >
            {saving ? (
              <Loader2 className="w-3 h-3 animate-spin text-amber-300" />
            ) : (
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
            )}
            Editing
          </button>
          {/* Page switcher — the theme's own navbar pages, exactly like the
              client's Edit Theme pill (anchors scroll, pages route). */}
          {editorPageList.length > 1 && (
            <select
              value={currentPage}
              onChange={(e) => openEditorPage(e.target.value)}
              title="Switch the page you are editing"
              className="max-w-[150px] cursor-pointer rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold text-white outline-none"
            >
              {editorPageList.map((row) => (
                <option key={row.id} value={row.id} className="text-slate-900">
                  {row.label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => stepHistory('undo')}
            disabled={!hist.undo}
            title="Undo (Ctrl+Z)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/85 hover:bg-white/10 disabled:opacity-30"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => stepHistory('redo')}
            disabled={!hist.redo}
            title="Redo (Ctrl+Shift+Z)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/85 hover:bg-white/10 disabled:opacity-30"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={runManualSave}
            disabled={!dirty || saveState === 'saving'}
            title={dirty ? 'Save and verify every change' : 'Everything is saved'}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-bold transition ${
              saveState === 'saving'
                ? 'bg-[#EE6330] text-white'
                : dirty
                  ? 'bg-white/10 text-white hover:bg-white/20'
                  : 'cursor-default bg-emerald-600/90 text-white'
            }`}
          >
            {saveState === 'saving' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Check className="w-3 h-3" />
            )}
            {saveState === 'saving' ? 'Saving' : dirty ? 'Save' : 'Saved'}
          </button>
          <a
            href={viewHref}
            title="Close editing and open the live site"
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-white/10 whitespace-nowrap"
          >
            <X className="w-3 h-3" /> Close editing
          </a>
          {schemaScore != null && (
            <button
              type="button"
              onClick={() => setSchemaOpen((v) => !v)}
              title="Visual schema coverage — 100% required to publish"
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-black ${
                schemaScore >= 100 ? 'bg-emerald-600/90 text-white' : 'bg-amber-500/90 text-white'
              }`}
            >
              {schemaScore >= 100 ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
              {schemaScore}%
            </button>
          )}
          <button
            type="button"
            onClick={() => setEditMenu((v) => !v)}
            title="More actions"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/80 hover:bg-white/10"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {editMenu && (
            <>
              <span className="h-4 w-px bg-white/20" />
              {savedAt && !saving && (
                <span className="inline-flex items-center gap-1 px-1.5 text-[9px] font-semibold text-emerald-300 whitespace-nowrap">
                  <Check className="w-3 h-3" /> {savedAt}
                </span>
              )}
              <a
                href={viewHref}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-white/10 whitespace-nowrap"
              >
                <Eye className="w-3 h-3" /> View site
              </a>
              <Link
                to="/admin/themes"
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-white/10 whitespace-nowrap"
              >
                <ArrowLeft className="w-3 h-3" /> Themes
              </Link>
            </>
          )}
        </div>
      )}

      {!isInlineEditContext() && !admin && (
        <div className="fixed bottom-4 left-4 z-50">
          <Link
            to="/#websites"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#1D2B4F] text-white text-[11px] font-semibold shadow-lg hover:opacity-95"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Design Portfolio
          </Link>
        </div>
      )}

      {standaloneEditor && schemaOpen && schemaReport && (
        <SchemaCheckPanel
          report={schemaReport}
          score={schemaScore}
          verified={payload?.theme?.schema_status === 'verified'}
          verifiedAt={payload?.theme?.schema_checked_at}
          onRescan={rescanSchema}
          onVerify={verifySchema}
          verifying={verifying}
          onFixWithAi={fixWithAi}
          fixing={fixing}
          onClose={() => setSchemaOpen(false)}
        />
      )}

      <div
        ref={siteRootRef}
        data-site-root="1"
        data-site-brand-color={brandColorOverride(view?.theme_controls)}
        data-site-section-style={JSON.stringify(view?.theme_controls?.section_style || {})}
        data-site-sections={JSON.stringify(view?.theme_controls?.sections || {})}
        data-site-font={JSON.stringify({
          family: fontChoice.family || '',
          scope: fontChoice.scope || 'all',
          weight: fontChoice.weight || 'regular',
        })}
      >
        <WebsiteFontScope website={{ font: view?.theme_controls?.font }}>
          <ThemeView
        slug=""
        qs=""
        siteBase={viewBase}
        sitePrefixKey="school"
        activePage={customPage ? customPage.id : previewPage}
        customPage={customPage}
        w={{
          ...(view || w),
          programs: w.programs || [],
          faqs: w.faqs || [],
          theme_swatch: siteSwatch,
        }}
        notices={[]}
        pal={pal}
        waHref=""
        isSample
        admForm={admForm}
        setAdmForm={setAdmForm}
        handleAdmissionSubmit={(e) => e?.preventDefault?.()}
        submittingAdm={false}
        submittedRef={{ current: false }}
        contact={contact}
        setContact={setContact}
        handleContactSubmit={(e) => e?.preventDefault?.()}
        sendingContact={false}
        admInquiry={admInquiry}
        setAdmInquiry={setAdmInquiry}
        handleAdmissionInquirySubmit={(e) => e?.preventDefault?.()}
        sendingAdmInquiry={false}
        mapUrl=""
        navItems={navItems}
        hasAdmissionForm
        hasEnquiryForm={false}
        />
        </WebsiteFontScope>
      </div>
    </div>
  );
}
