import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Building2,
  Check,
  ChevronDown,
  ExternalLink,
  GraduationCap,
  HelpCircle,
  ImagePlus,
  Loader2,
  Palette,
  Phone,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';
import { SkeletonPanel } from './ui/Loading';
import { resizeGalleryImage } from '../lib/galleryPhotos';
import { getThemeStock, themeImageSlots } from '../lib/themeImages';
import { SLOT_KEYS } from '../lib/themeStockImages';
import { siteHref } from '../lib/siteRoutes';
import { INLINE_MSG, getPath, setPath } from '../lib/inlineEditor';
import { cleanSlug, makePage } from '../lib/sitePages';
import { applyAiValues, aiFieldBatches, buildPageBlocks, suggestSections } from '../lib/pageBlueprint';
import { editorTabs } from '../lib/siteEditorTabs';
import { makeRemoval, describeRemoval, restoreEntry, withRemoval } from '../lib/siteRestore';
import { siteCopy } from '../lib/siteCategoryCopy';
import AdminThemeContentPanel from './AdminThemeContentPanel';

// Tab icons are logical — every tab id comes from the theme, not a fixed list.
const TAB_ICONS = {
  sparkles: Sparkles,
  home: Building2,
  about: BookOpen,
  services: GraduationCap,
  admissions: Sparkles,
  gallery: ImagePlus,
  faq: HelpCircle,
  images: ImagePlus,
  contact: Phone,
  nav: Palette,
};

const SOCIAL_KEYS = ['facebook', 'instagram', 'youtube', 'twitter'];

function Text({ label, value, onChange, rows, placeholder, hint }) {
  const cls = 'w-full px-2.5 py-1.5 text-[11px] border border-gray-200 rounded-md focus:outline-none focus:border-[#EE6330]';
  return (
    <label className="block">
      <span className="block text-[10px] font-semibold text-gray-500 mb-0.5">{label}</span>
      {rows ? (
        <textarea rows={rows} value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cls} />
      ) : (
        <input value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cls} />
      )}
      {hint && <span className="block text-[9px] text-gray-400 mt-0.5">{hint}</span>}
    </label>
  );
}

function Card({ title, children, action }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function RowShell({ children, onUp, onDown, onDelete }) {
  return (
    <div className="rounded-lg border border-gray-200 p-2 space-y-1.5 bg-[#FCFCFD]">
      <div className="flex items-center justify-end gap-1">
        <button type="button" onClick={onUp} className="p-0.5 text-gray-400 hover:text-gray-700" title="Move up">
          <ArrowUp className="w-3 h-3" />
        </button>
        <button type="button" onClick={onDown} className="p-0.5 text-gray-400 hover:text-gray-700" title="Move down">
          <ArrowDown className="w-3 h-3" />
        </button>
        <button type="button" onClick={onDelete} className="p-0.5 text-red-400 hover:text-red-600" title="Delete">
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
      {children}
    </div>
  );
}

export default function AdminSitePagesEditor({ schoolId, website, onSaved, scope = 'admin', bare = false, onCloseEdit, previewToken = '', previewTheme = '' }) {
  const isClient = scope === 'client';
  const copy = useMemo(
    () => siteCopy(website?.business_category || website?.category),
    [website?.business_category, website?.category]
  );
  const base = isClient ? '/website/me' : `/website/admin/clients/${schoolId}`;
  const [tab, setTab] = useState('inline');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState('');
  const [bareMenu, setBareMenu] = useState(false);
  const [barePanel, setBarePanel] = useState(false);
  const [histCounts, setHistCounts] = useState({ undo: 0, redo: 0 });
  const [uploading, setUploading] = useState(false);
  const [data, setData] = useState(null);
  const fileRef = useRef(null);
  const frameRef = useRef(null);
  const dataRef = useRef(null);
  // Live website meta (photo limits etc.) for handlers mounted once.
  const websiteRef = useRef(null);
  websiteRef.current = website;
  // Save guards: the JSON the server last confirmed, plus a single in-flight PUT.
  const lastSentRef = useRef('');
  const inflightRef = useRef(false);
  const queuedRef = useRef(null);
  // Whole-document undo / redo history, same model as the theme preview page.
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const broadcastHistory = () => {
    frameRef.current?.contentWindow?.postMessage(
      { type: INLINE_MSG, action: 'history', undo: undoRef.current.length, redo: redoRef.current.length },
      '*'
    );
    setHistCounts({ undo: undoRef.current.length, redo: redoRef.current.length });
  };
  const pushHistory = (snapshot) => {
    if (!snapshot) return;
    undoRef.current.push(JSON.parse(JSON.stringify(snapshot)));
    if (undoRef.current.length > 60) undoRef.current.shift();
    redoRef.current = [];
    broadcastHistory();
  };

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // While the visual editor is mounted, the top-right corner is taken by the
  // toolbar and the 300px panel — a global top-right toast lands straight on
  // top of them. This flag lets index.css move toasts to the bottom edge.
  useEffect(() => {
    const root = document.body;
    root.dataset.siteEditor = '1';
    return () => {
      delete root.dataset.siteEditor;
    };
  }, []);

  // Pages mirror the theme: same labels/order as the client's live navbar.
  const tabs = useMemo(() => {
    const site = { ...(website || {}), programs: data?.programs || website?.programs || [] };
    return editorTabs({ website: site, copy });
  }, [website, data?.programs, copy]);

  useEffect(() => {
    if (tabs.length && !tabs.some((t) => t.id === tab)) setTab(tabs[0].id);
  }, [tabs, tab]);

  // The handler below is mounted once; read the current tabs through a ref.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  /**
   * A console tab and a preview page are the same thing: pick a tab and the
   * frame routes there (Home, About, Academics, Notices, a custom page…), so the
   * client is looking at the page whose content they are about to edit.
   */
  const pickTab = (id) => {
    setTab(id);
    const row = tabs.find((t) => t.id === id);
    if (!row || typeof row.section !== 'string') return;
    postToFrame({ action: 'open-page', page: row.section || 'home' });
  };

  useEffect(() => {
    let alive = true;
    if (!isClient && !schoolId) return undefined;
    setLoading(true);
    apiFetch(`${base}/site-content`)
      .then((res) => {
        if (!alive) return;
        const w = res.website || {};
        setData({
          brand_name: w.brand_name || '',
          tagline: w.tagline || '',
          logo_url: w.logo_url || '',
          hero_title: w.hero_title || '',
          hero_subtitle: w.hero_subtitle || '',
          board: w.board || '',
          admissions_open: w.admissions_open !== false,
          admission_session: w.admission_session || '',
          admission_notice: w.admission_notice || '',
          classes_offered: w.classes_offered || '',
          admission_fee_note: w.admission_fee_note || '',
          about_title: w.about_title || '',
          about_description: w.about_description || '',
          principal_message: w.principal_message || '',
          leader_name: w.leader_name || '',
          leader_designation: w.leader_designation || '',
          leader_photo_url: w.leader_photo_url || '',
          leader_experience: w.leader_experience || '',
          leader_quote: w.leader_quote || '',
          review_label: w.review_label || '',
          team: Array.isArray(w.team) ? w.team : [],
          years_excellence: w.years_excellence || '',
          affiliation_no: w.affiliation_no || '',
          school_code: w.school_code || '',
          phone: w.phone || '',
          whatsapp: w.whatsapp || '',
          email: w.email || '',
          address: w.address || '',
          city: w.city || '',
          school_hours: w.school_hours || '',
          transport_available: w.transport_available !== false,
          transport_note: w.transport_note || '',
          google_maps_url: w.google_maps_url || '',
          social: w.social || {},
          theme_images: w.theme_images && typeof w.theme_images === 'object' ? w.theme_images : {},
          theme_controls: res.theme_controls && typeof res.theme_controls === 'object' ? res.theme_controls : {},
          programs: Array.isArray(w.programs) ? w.programs : [],
          gallery: Array.isArray(w.gallery) ? w.gallery : [],
          photos: Array.isArray(w.photos) ? w.photos : [],
          videos: Array.isArray(w.videos) ? w.videos : [],
          faqs: Array.isArray(w.faqs) ? w.faqs : [],
        });
      })
      .catch((err) => toast.error(err.message || 'Could not load website data'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [schoolId, base, isClient]);

  const set = (key, val) => setData((d) => ({ ...d, [key]: val }));
  const slug = website?.slug || '';
  const siteCategory = website?.category || website?.business_category || '';
  // The message handler below is mounted once, so it reads the latest category
  // through a ref instead of a stale closure value.
  const siteCategoryRef = useRef(siteCategory || 'school');
  siteCategoryRef.current = siteCategory || 'school';
  // Page the iframe should LOAD with ('' = home). Only initial mount and a
  // client change touch this: once the frame is live, page switching happens
  // inside it over postMessage, so the iframe is never reloaded and the open
  // panel, the unsaved draft and the undo history all survive a page switch.
  const [mountPath, setMountPath] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('page') || '';
    } catch {
      return '';
    }
  });
  // The page the frame is currently showing ('' = home) — mirrors the frame so
  // the console URL keeps `?page=` and a reload reopens the same page.
  const [framePath, setFramePath] = useState(mountPath);
  // Page list + active page, published by the site inside the frame (it is the
  // only place that knows the theme's real navbar).
  const [pageInfo, setPageInfo] = useState({ page: 'home', pages: [] });
  // Read from message handlers, which are bound once — never a stale page.
  const pageInfoRef = useRef(pageInfo);
  pageInfoRef.current = pageInfo;
  // Remember the page in the console URL so a reload keeps it.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (framePath) url.searchParams.set('page', framePath);
      else url.searchParams.delete('page');
      window.history.replaceState(null, '', url.toString());
    } catch {
      /* no history in this context */
    }
  }, [framePath]);
  const slugRef = useRef('');
  slugRef.current = slug;
  // Reset to Home when the *client* changes (slug/category), but never on the
  // first render — that would throw away the page restored from `?page=`.
  const siteKeyRef = useRef('');
  useEffect(() => {
    const key = `${slug}|${siteCategory}`;
    if (!siteKeyRef.current) {
      siteKeyRef.current = key;
      return;
    }
    if (siteKeyRef.current === key) return;
    siteKeyRef.current = key;
    setFramePath('');
    setMountPath('');
  }, [slug, siteCategory]);
  // Visual Editor loads the real published site in an iframe. `?edit=1` turns on
  // click-to-edit only inside an iframe, so a public visitor can never edit.
  const editSrc = useMemo(() => {
    if (!slug) return '';
    const base = siteHref(siteCategory, slug);
    // The frame loads the page the client was editing. After mount, switching is
    // done inside the frame (postMessage), so this must NOT follow `framePath` —
    // changing the src would reload the iframe and close the editor panel.
    const path = mountPath ? `${base}/${mountPath}` : base;
    const q = new URLSearchParams({ edit: '1' });
    if (bare) q.set('chrome', 'host');
    // A draft (unpublished) site only renders with the admin preview token.
    if (previewToken) q.set('preview_token', previewToken);
    // Editing a design picked from the theme grid keeps that design AND the
    // tenant's own data, exactly like the card thumbnail that opened it.
    if (previewTheme) {
      q.set('preview_theme', previewTheme);
      q.set('own', '1');
    }
    return `${path}?${q.toString()}`;
  }, [siteCategory, slug, mountPath, bare, previewToken, previewTheme]);

  // Same page without the edit flag — a real "view" URL that keeps the draft token.
  const viewSrc = useMemo(() => {
    if (!editSrc) return '';
    const [path, q = ''] = editSrc.split('?');
    const params = new URLSearchParams(q);
    params.delete('edit');
    const out = params.toString();
    return out ? `${path}?${out}` : path;
  }, [editSrc]);

  const reloadFrame = () => {
    try {
      frameRef.current?.contentWindow?.location.reload();
    } catch {
      /* ignore */
    }
  };

  // Save a patch from the live page, then refresh the frame so the client sees
  // exactly what the world sees (server-normalised values included).
  //
  // A colour drag used to fire one PUT per pixel ("Saved saved saved"). Three
  // guards keep the write count honest: an unchanged payload is skipped, only one
  // request is in flight at a time, and a burst collapses to its newest state
  // instead of queueing every intermediate one.
  async function persist(next, okMsg) {
    if (!next) return;
    pushHistory(dataRef.current);
    dataRef.current = next;
    setData(next);
    if (inflightRef.current) {
      // Coalesce: the newest state wins, intermediate frames are dropped.
      queuedRef.current = { next, okMsg };
      return;
    }
    await send(next, okMsg);
  }

  async function send(next, okMsg) {
    const payload = JSON.stringify(next);
    if (payload === lastSentRef.current) return;
    inflightRef.current = true;
    try {
      const res = await apiFetch(`${base}/site-content`, { method: 'PUT', body: JSON.stringify(next) });
      lastSentRef.current = payload;
      // One toast for the whole burst — a stacked "Saved" wall reads as a bug.
      toast.success(okMsg || 'Saved — live on the site', { id: 'site-save' });
      if (res.website) onSaved?.(res.website);
      // Push the stored copy straight into the frame so it re-renders in place.
      // A full reload used to reset the editor panel, which made every nav
      // click look like it did nothing.
      const live = res.website || next;
      frameRef.current?.contentWindow?.postMessage(
        { type: INLINE_MSG, action: 'site-updated', website: live, theme_controls: res.theme_controls },
        '*'
      );
      frameRef.current?.contentWindow?.postMessage({ type: INLINE_MSG, action: 'saved' }, '*');
    } catch (err) {
      toast.error(err.message || 'Save failed');
      reloadFrame();
    } finally {
      inflightRef.current = false;
      const queued = queuedRef.current;
      queuedRef.current = null;
      if (queued) await send(queued.next, queued.okMsg);
    }
  }

  useEffect(() => {
    function onMsg(event) {
      const msg = event.data;
      if (!msg || msg.type !== INLINE_MSG) return;
      if (frameRef.current && event.source && event.source !== frameRef.current.contentWindow) return;
      if (msg.action === 'update') {
        // One write per change. `removal` rides along when the update is itself a
        // deletion (a photo, list item, section or menu link), so the site JSON
        // and its recovery ledger are stored in the same PUT.
        const patched = setPath(dataRef.current || {}, msg.key, msg.value);
        // `hidden` carries the renumbered whole-row paths for the same change,
        // so one PUT stores the array, the ledger and the hidden list together.
        const next = Array.isArray(msg.hidden)
          ? setPath(patched, 'theme_controls.hidden_items', msg.hidden)
          : patched;
        persist(msg.removal ? withRemoval(next, makeRemoval(msg.removal)) : next);
      } else if (msg.action === 'page-state') {
        // The site tells us which page is open and which pages exist, because
        // only it knows the theme's real navbar. The switcher below mirrors it.
        const pages = Array.isArray(msg.pages) ? msg.pages : [];
        setPageInfo({ page: String(msg.page || 'home'), pages });
        // Keep the console tab on the page the client is actually looking at.
        const active = String(msg.page || 'home').toLowerCase();
        const match = (tabsRef.current || []).find(
          (t) => t.id === active || (typeof t.section === 'string' && String(t.section).toLowerCase() === active)
        );
        if (match) setTab((cur) => (cur === match.id ? cur : match.id));
        // The row itself carries the URL segment — no need to parse hrefs.
        const row = pages.find((p) => String(p.id) === active);
        setFramePath(row ? String(row.section || '') : '');
      } else if (msg.action === 'page-changed') {
        // A nav click inside the site (already routed client-side) — keep the
        // host's own page state in sync so a later re-render stays put.
        const href = String(msg.href || '');
        const base = siteHref(siteCategoryRef.current || 'school', slugRef.current || '');
        const clean = href.split('?')[0].split('#')[0];
        setFramePath(clean.startsWith(base) ? clean.slice(base.length).replace(/^\/+/, '') : '');
      } else if (msg.action === 'hide-item') {
        // Remove one element from the page (a stats card, a highlight, a single
        // field). The theme row is untouched — Restore brings it back. The
        // element is gone from the DOM now, so the ledger is its only way home
        // after a refresh; both writes share this one PUT.
        const path = String(msg.path || '').trim();
        const cur = dataRef.current || {};
        const rows = Array.isArray(cur.theme_controls?.hidden_items)
          ? cur.theme_controls.hidden_items
          : [];
        if (!path || rows.includes(path)) return;
        const entry = makeRemoval({
          kind: String(msg.kind || 'element'),
          label: msg.label,
          section: msg.section,
          page: msg.page || pageInfoRef.current?.page || 'home',
          path,
        });
        persist(
          withRemoval(
            setPath(cur, 'theme_controls.hidden_items', [...rows, path]),
            entry
          ),
          `${entry.label || 'Element'} removed — Restore to bring it back`
        );
      } else if (msg.action === 'record-removal') {
        // Something that is deleted outright (section, page, menu link) — there
        // is no hidden path to flip back, so the entry carries the removed value
        // itself and Restore re-inserts it at the same index.
        const entry = makeRemoval({
          kind: msg.kind,
          label: msg.label,
          section: msg.section,
          page: msg.page || pageInfoRef.current?.page || 'home',
          path: msg.path,
          index: msg.index,
          payload: msg.payload,
        });
        persist(withRemoval(dataRef.current || {}, entry), `${entry.label || 'Element'} removed — Restore to bring it back`);
      } else if (msg.action === 'restore-removed') {
        // Re-insert one removed value from the ledger (one PUT, undoable).
        const entry = msg.entry || {};
        const label = String(entry.label || '').trim() || 'Element';
        persist(restoreEntry(dataRef.current || {}, entry), `${label} restored`);
      } else if (msg.action === 'restore-all-removed') {
        // Restore the whole ledger, or just the entries the panel listed.
        const wanted = Array.isArray(msg.entries) && msg.entries.length ? msg.entries : null;
        const cur = dataRef.current || {};
        const all = Array.isArray(cur.theme_controls?.removed_items)
          ? cur.theme_controls.removed_items
          : [];
        const picked = wanted || all;
        if (!picked.length) return;
        let next = cur;
        // Oldest first, so the stored indexes still line up with the arrays.
        [...picked].reverse().forEach((entry) => {
          next = restoreEntry(next, entry);
        });
        persist(next, `${picked.length} removed element${picked.length === 1 ? '' : 's'} restored`);
      } else if (msg.action === 'restore-item') {
        // Put this one element back exactly as the shared theme shipped it.
        (async () => {
          const reply = (payload) =>
            frameRef.current?.contentWindow?.postMessage({ type: INLINE_MSG, ...payload }, '*');
          try {
            const res = await apiFetch(`${base}/theme-restore`, {
              method: 'POST',
              body: JSON.stringify({
                scope: 'item',
                keys: [msg.key].filter(Boolean),
                paths: [msg.path].filter(Boolean),
              }),
            });
            const live = res.website || {};
            setData((d) => ({
              ...(d || {}),
              theme_images: live.theme_images || {},
              theme_controls: res.theme_controls || live.theme_controls || {},
            }));
            dataRef.current = {
              ...(dataRef.current || {}),
              theme_images: live.theme_images || {},
              theme_controls: res.theme_controls || live.theme_controls || {},
            };
            if (live && Object.keys(live).length) onSaved?.(live);
            frameRef.current?.contentWindow?.postMessage(
              {
                type: INLINE_MSG,
                action: 'site-updated',
                website: live,
                theme_controls: res.theme_controls || live.theme_controls,
              },
              '*'
            );
            toast.success('Element restored from the theme');
            reply({ action: 'saved' });
          } catch (err) {
            toast.error(err.message || 'Could not restore this element');
            reloadFrame();
          }
        })();
      } else if (msg.action === 'ready') {
        broadcastHistory();
      } else if (msg.action === 'undo' || msg.action === 'redo') {
        const from = msg.action === 'undo' ? undoRef.current : redoRef.current;
        const to = msg.action === 'undo' ? redoRef.current : undoRef.current;
        if (!from.length) return;
        const snapshot = from.pop();
        to.push(JSON.parse(JSON.stringify(dataRef.current || {})));
        dataRef.current = snapshot;
        setData(snapshot);
        (async () => {
          try {
            const res = await apiFetch(`${base}/site-content`, { method: 'PUT', body: JSON.stringify(snapshot) });
            if (res.website) onSaved?.(res.website);
            frameRef.current?.contentWindow?.postMessage(
              { type: INLINE_MSG, action: 'site-updated', website: res.website || snapshot, theme_controls: res.theme_controls },
              '*'
            );
          } catch (err) {
            toast.error(err.message || 'Undo failed');
            reloadFrame();
          } finally {
            broadcastHistory();
          }
        })();
      } else if (msg.action === 'save-now') {
        // Manual Save from the editor: write the whole document once and confirm it.
        (async () => {
          const reply = (payload) =>
            frameRef.current?.contentWindow?.postMessage({ type: INLINE_MSG, ...payload }, '*');
          try {
            const res = await apiFetch(`${base}/site-content`, { method: 'PUT', body: JSON.stringify(dataRef.current || {}) });
            const at = new Date().toLocaleTimeString();
            toast.success('All changes saved');
            if (res?.website) onSaved?.(res.website);
            reply({ action: 'save-verified', at, ok: true });
          } catch (err) {
            reply({ action: 'error', message: err.message || 'Save failed' });
          }
        })();
      } else if (msg.action === 'pages-get') {
        const rows = dataRef.current?.theme_controls?.pages;
        frameRef.current?.contentWindow?.postMessage(
          { type: INLINE_MSG, action: 'pages-result', pages: Array.isArray(rows) ? rows : [] },
          '*'
        );
      } else if (msg.action === 'open-page') {
        const pageSlug = String(msg.slug || '').trim();
        const siteSlug = slugRef.current;
        if (pageSlug && siteSlug && frameRef.current) {
          setFramePath(pageSlug);
          const q = new URLSearchParams({ edit: '1' });
          if (previewToken) q.set('preview_token', previewToken);
          if (previewTheme) {
            q.set('preview_theme', previewTheme);
            q.set('own', '1');
          }
          frameRef.current.src = `${siteHref(siteCategoryRef.current, siteSlug)}/${pageSlug}?${q.toString()}`;
        }
      } else if (msg.action === 'page-add') {
        (async () => {
          const reply = (payload) =>
            frameRef.current?.contentWindow?.postMessage({ type: INLINE_MSG, ...payload }, '*');
          const rows = Array.isArray(dataRef.current?.theme_controls?.pages) ? dataRef.current.theme_controls.pages : [];
          const label = String(msg.label || '').trim().slice(0, 60);
          const slug = cleanSlug(msg.slug) || cleanSlug(label);
          if (!label || !slug || rows.some((p) => cleanSlug(p?.slug) === slug)) {
            toast.error('That page URL is already used.');
            reply({ action: 'pages-result', pages: rows, note: `/${slug} is already used — pick another URL.` });
            return;
          }
          let draft = makePage(label, slug, rows.length);
          // A page is built from real sections — never a blank sheet. The client
          // picks the sections in the editor; the AI fills those exact sections.
          const kinds = Array.isArray(msg.sections) && msg.sections.length ? msg.sections : suggestSections(label);
          const category = siteCategoryRef.current || 'school';
          const blocks = buildPageBlocks(kinds, category);
          draft = { ...draft, title: label, body: '', blocks };
          let note = `Page /${slug} added with ${blocks.length} sections — click any text to edit it.`;
          if (msg.ai) {
            try {
              let written = blocks;
              for (const batch of aiFieldBatches(blocks, label)) {
                const res = await apiFetch(isClient ? '/website/ai/site-text' : `/website/admin/clients/${schoolId}/ai-site-text`, {
                  method: 'POST',
                  body: JSON.stringify({
                    mode: 'generate',
                    section: label,
                    tone: msg.tone || 'professional',
                    instruction: `Write the ${kinds.length} sections of the “${label}” page for this website. ${
                      String(msg.brief || '').slice(0, 400) || ''
                    } Keep every line short and specific to ${label}.`,
                    category,
                    fields: batch,
                  }),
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
          await persist(
            setPath(dataRef.current || {}, 'theme_controls.pages', [...rows, draft]),
            note
          );
          reply({
            action: 'pages-result',
            pages: Array.isArray(dataRef.current?.theme_controls?.pages) ? dataRef.current.theme_controls.pages : [],
            note,
            // The freshly created page opens itself (client-side route, no reload)
            created: slug,
          });
        })();
      } else if (msg.action === 'page-remove') {
        const rows = Array.isArray(dataRef.current?.theme_controls?.pages) ? dataRef.current.theme_controls.pages : [];
        const index = rows.findIndex((p) => p?.id === msg.id);
        const removed = index >= 0 ? rows[index] : null;
        // Deleting a page destroys it — keep the row so it can be brought back
        // from the Removed list (its sections live in `page_blocks`).
        const next = setPath(dataRef.current || {}, 'theme_controls.pages', rows.filter((p) => p?.id !== msg.id));
        persist(
          removed
            ? withRemoval(
                next,
                makeRemoval({
                  kind: 'page',
                  label: removed.label || removed.slug || 'Page',
                  section: removed.slug || '',
                  page: pageInfoRef.current?.page || 'home',
                  path: 'theme_controls.pages',
                  index,
                  payload: removed,
                })
              )
            : next,
          removed ? `Page “${removed.label || removed.slug}” removed — Restore to bring it back` : 'Page removed'
        );
      } else if (msg.action === 'ai') {
        (async () => {
          const reply = (payload) =>
            frameRef.current?.contentWindow?.postMessage({ type: INLINE_MSG, requestId: msg.requestId, ...payload }, '*');
          try {
            const res = await apiFetch(isClient ? '/website/ai/site-text' : `/website/admin/clients/${schoolId}/ai-site-text`, {
              method: 'POST',
              body: JSON.stringify({
                fields: Array.isArray(msg.fields) ? msg.fields : [],
                mode: msg.mode || 'rewrite',
                section: msg.section || '',
                tone: msg.tone || '',
                instruction: msg.instruction || '',
                category: siteCategoryRef.current || 'school',
              }),
            });
            const values = res?.values && typeof res.values === 'object' ? res.values : {};
            if (!Object.keys(values).length) throw new Error('AI returned no text. Try again.');
            if (msg.mode === 'fill') {
              let next = dataRef.current || {};
              Object.entries(values).forEach(([k, v]) => {
                next = setPath(next, k, v);
              });
              persist(next, `${Object.keys(values).length} elements written with AI`);
              reply({ action: 'ai-result', values });
            } else {
              reply({ action: 'ai-result', values });
            }
          } catch (err) {
            reply({ action: 'ai-error', message: err.message || 'AI request failed' });
            toast.error(err.message || 'AI request failed');
          }
        })();
      } else if (msg.action === 'photo-add' && Array.isArray(msg.files) && msg.files.length) {
        (async () => {
          const reply = (payload) =>
            frameRef.current?.contentWindow?.postMessage({ type: INLINE_MSG, ...payload }, '*');
          try {
            const added = [];
            for (const file of msg.files.slice(0, 15)) {
              const fd = new FormData();
              fd.append('file', file);
              const up = await apiFetch('/media/gallery-photo', { method: 'POST', body: fd });
              if (up?.url) added.push({ url: up.url, caption: '' });
            }
            if (!added.length) throw new Error('No photo could be uploaded.');
            const cur = dataRef.current || {};
            const path = msg.key || 'photos';
            const rows = Array.isArray(getPath(cur, path)) ? getPath(cur, path) : [];
            const cap = Math.max(1, Number(websiteRef.current?.gallery_photo_limit) || 50);
            const room = Math.max(0, cap - rows.length);
            if (!room) throw new Error(`Photo limit reached (${cap}). Delete one to add another.`);
            await persist(
              setPath(cur, path, [...rows, ...added.slice(0, room)]),
              `${Math.min(added.length, room)} photo added`
            );
            reply({ action: 'photos-added', count: Math.min(added.length, room) });
          } catch (err) {
            toast.error(err.message || 'Photo upload failed');
            reply({ action: 'error', message: err.message || 'Photo upload failed' });
          }
        })();
      } else if (msg.action === 'image-file' && msg.file) {
        (async () => {
          try {
            const fd = new FormData();
            fd.append('file', msg.file);
            const up = await apiFetch('/media/website-image', { method: 'POST', body: fd });
            await persist(setPath(dataRef.current || {}, msg.key, up.url), 'Photo updated');
          } catch (err) {
            toast.error(err.message || 'Photo upload failed');
            reloadFrame();
          }
        })();
      }
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);
  // Image slots are worded for this client's industry (gym ≠ smart classrooms)
  // and preview the exact stock photo the live theme renders right now.
  const imageSlots = useMemo(
    () =>
      themeImageSlots(
        copy.id,
        `${website?.theme_label || website?.theme_color || website?.brand_name || 'Your Institution'}#${
          website?.theme_design?.image_variant || 0
        }`
      ),
    [copy.id, website?.theme_label, website?.theme_color, website?.brand_name, website?.theme_design?.image_variant]
  );
  const themeStock = useMemo(() => getThemeStock(website), [website]);
  // The live gallery falls back to these five category photos until the client uploads.
  const stockGallery = useMemo(
    () =>
      SLOT_KEYS.slice(1).map((key) => ({
        key,
        url: themeStock[key],
        label: imageSlots.find((s) => s.key === key)?.label || key,
      })),
    [themeStock, imageSlots]
  );

  const listOps = (key) => ({
    add: (row) => setData((d) => ({ ...d, [key]: [...(d[key] || []), row] })),
    patch: (idx, patch) =>
      setData((d) => {
        const next = [...(d[key] || [])];
        next[idx] = { ...next[idx], ...patch };
        return { ...d, [key]: next };
      }),
    remove: (idx) =>
      setData((d) => ({ ...d, [key]: (d[key] || []).filter((_r, i) => i !== idx) })),
    move: (idx, dir) =>
      setData((d) => {
        const next = [...(d[key] || [])];
        const t = idx + dir;
        if (t < 0 || t >= next.length) return d;
        [next[idx], next[t]] = [next[t], next[idx]];
        return { ...d, [key]: next };
      }),
  });

  const programs = useMemo(() => listOps('programs'), []);
  const [newCategory, setNewCategory] = useState('');

  const programmeGroups = useMemo(() => {
    const groups = new Map();
    (data?.programs || []).forEach((p, idx) => {
      const key = String(p.category || '').trim();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ p, idx });
    });
    return [...groups.entries()].map(([name, rows]) => ({ name, rows }));
  }, [data]);

  function addCategory() {
    const name = newCategory.trim();
    if (!name) return;
    const exists = (data.programs || []).some((p) => String(p.category || '').trim().toLowerCase() === name.toLowerCase());
    if (!exists) programs.add({ title: '', description: '', category: name, meta: '' });
    setNewCategory('');
  }

  function renameCategory(oldName, nextName) {
    setData((d) => ({
      ...d,
      programs: (d.programs || []).map((p) => (String(p.category || '').trim() === oldName ? { ...p, category: nextName } : p)),
    }));
  }

  function removeCategory(name) {
    setData((d) => ({
      ...d,
      programs: (d.programs || []).map((p) => (String(p.category || '').trim() === name ? { ...p, category: '' } : p)),
    }));
  }
  const gallery = useMemo(() => listOps('gallery'), []);
  const photos = useMemo(() => listOps('photos'), []);
  const videos = useMemo(() => listOps('videos'), []);
  const faqs = useMemo(() => listOps('faqs'), []);

  async function uploadLogo(file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/media/school-logo', { method: 'POST', body: fd });
      set('logo_url', res.url);
      toast.success('Logo uploaded — remember to Save');
    } catch (err) {
      toast.error(err.message || 'Logo upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function uploadLeader(file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/media/website-image', { method: 'POST', body: fd });
      set('leader_photo_url', res.url);
      toast.success('Leader photo uploaded — remember to Save');
    } catch (err) {
      toast.error(err.message || 'Photo upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function uploadPhotos(files) {
    const picked = Array.from(files || []).filter(Boolean);
    if (!picked.length) return;
    setUploading(true);
    try {
      const added = [];
      for (const file of picked.slice(0, 10)) {
        const resized = await resizeGalleryImage(file);
        const fd = new FormData();
        fd.append('file', resized);
        const media = await apiFetch('/media/gallery-photo', { method: 'POST', body: fd });
        added.push({ url: media.url, caption: '' });
      }
      setData((d) => ({ ...d, photos: [...(d.photos || []), ...added] }));
      toast.success(`${added.length} photo(s) added — remember to Save`);
    } catch (err) {
      toast.error(err.message || 'Photo upload failed');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function uploadThemeImage(key, file) {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/media/website-image', { method: 'POST', body: fd });
      set('theme_images', { ...(data.theme_images || {}), [key]: res.url });
      toast.success('Image uploaded — remember to Save');
    } catch (err) {
      toast.error(err.message || 'Image upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    if (!data) return;
    setSaving(true);
    try {
      const res = await apiFetch(`${base}/site-content`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
      toast.success(res.message || 'Website content saved');
      if (res.website) onSaved?.(res.website);
      setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      frameRef.current?.contentWindow?.postMessage({ type: INLINE_MSG, action: 'saved' }, '*');
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  // Undo a theme customisation back to the design as shipped. Overrides are only
  // ever stored on this client's own row, so other clients sharing the same
  // design keep their own look.
  const RESTORE_SCOPES = [
    { scope: 'images', label: 'Original images', hint: 'Hero, banners & photos' },
    { scope: 'texts', label: 'Original wording', hint: 'All overridden copy & labels' },
    { scope: 'sections', label: 'Show all sections', hint: 'Un-hide sections and cards' },
    { scope: 'removed', label: 'Clear the removed list', hint: 'Un-hide everything deleted' },
    { scope: 'style', label: 'Original colours & font', hint: 'Brand colour, font, section skin' },
    { scope: 'all', label: 'Restore the whole theme', hint: 'Everything above (contact details are kept)' },
  ];
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState('');

  async function restoreTheme(scope, label) {
    if (!window.confirm(`Restore ${label.toLowerCase()}? Your current customisations for this are removed.`)) return;
    setRestoring(scope);
    try {
      const res = await apiFetch(`${base}/theme-restore`, {
        method: 'POST',
        body: JSON.stringify({ scope }),
      });
      toast.success(res.message || 'Theme restored');
      if (res.website) {
        // Only the presentation drafts change; contact details and galleries stay.
        setData((d) => ({
          ...d,
          theme_images: res.website.theme_images || {},
          theme_controls: res.website.theme_controls || {},
        }));
        onSaved?.(res.website);
      }
      reloadFrame();
      setRestoreOpen(false);
    } catch (err) {
      toast.error(err.message || 'Could not restore the theme');
    } finally {
      setRestoring('');
    }
  }

  // Bring back one deleted element from the removal ledger (one PUT, undoable —
  // the same engine the in-frame panel uses).
  async function restoreRemoval(entry) {
    if (!entry) return;
    const info = describeRemoval(entry);
    setRestoreOpen(false);
    await persist(restoreEntry(dataRef.current || {}, entry), `${info.label} restored`);
  }

  // Command the frame's inline editor (same channel the theme page uses).
  const postToFrame = (payload) => {
    frameRef.current?.contentWindow?.postMessage({ type: INLINE_MSG, ...payload }, '*');
  };

  const faqsCard = (
    <Card
      title={`${copy.faqs} (${data?.faqs?.length || 0})`}
      action={
        <button
          type="button"
          onClick={() => faqs.add({ question: '', answer: '' })}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold"
        >
          <Plus className="w-3 h-3" /> Add FAQ
        </button>
      }
    >
      {(data?.faqs || []).length === 0 && <p className="text-[11px] text-gray-400">No FAQs yet.</p>}
      <div className="space-y-1.5">
        {(data?.faqs || []).map((f, idx) => (
          <RowShell key={idx} onUp={() => faqs.move(idx, -1)} onDown={() => faqs.move(idx, 1)} onDelete={() => faqs.remove(idx)}>
            <Text label={copy.faqQuestion} value={f.question} onChange={(v) => faqs.patch(idx, { question: v })} />
            <Text label="Answer" value={f.answer} onChange={(v) => faqs.patch(idx, { answer: v })} rows={2} />
          </RowShell>
        ))}
      </div>
    </Card>
  );

  if (loading) {
    return (
      <div className="space-y-3">
        <SkeletonPanel lines={3} />
        <SkeletonPanel lines={5} />
      </div>
    );
  }
  if (!data) return <div className="py-8 text-center text-xs text-gray-400">No website data.</div>;

  // ── Bare mode: exactly the Website Themes → View → Edit chrome ──────────────
  // No toolbar and no side panels — the client's real site fills the tab and a
  // single floating pill runs the editor, just like the theme preview page.
  if (bare) {
    const liveHref = slug ? siteHref(siteCategory, slug) : '';
    return (
      <div className="relative min-h-screen bg-white">
        {editSrc ? (
          <iframe
            ref={frameRef}
            src={editSrc}
            title="Visual website editor"
            className="block h-screen w-full border-0 bg-white"
          />
        ) : (
          <div className="py-24 text-center text-xs text-gray-400">
            Publish this client's website first — the visual editor edits the live page.
          </div>
        )}
        <div
          className="fixed right-3 top-3 z-[10002] flex items-center gap-1 rounded-full bg-[#0f172a]/95 p-1 shadow-xl"
          onMouseLeave={() => setBareMenu(false)}
        >
          <button
            type="button"
            onClick={() => {
              const next = !barePanel;
              setBarePanel(next);
              postToFrame({ action: 'toggle-panel' });
            }}
            title={barePanel ? 'Close the elements panel' : 'Open the elements panel'}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white ${
              barePanel ? 'bg-[#EE6330]' : 'hover:bg-white/10'
            }`}
          >
            {saving ? (
              <Loader2 className="h-3 w-3 animate-spin text-amber-300" />
            ) : (
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
            )}
            Editing
          </button>
          {pageInfo.pages.length > 1 && (
            <select
              value={pageInfo.page}
              onChange={(e) => postToFrame({ action: 'open-page', page: e.target.value })}
              title="Switch the page you are editing"
              className="max-w-[130px] cursor-pointer rounded-full bg-white/15 px-2 py-1 text-[10px] font-bold text-white outline-none"
            >
              {pageInfo.pages.map((row) => (
                <option key={row.id} value={row.id} className="text-slate-900">
                  {row.label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => postToFrame({ action: 'undo' })}
            disabled={!histCounts.undo}
            title="Undo (Ctrl+Z)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/85 hover:bg-white/10 disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => postToFrame({ action: 'redo' })}
            disabled={!histCounts.redo}
            title="Redo (Ctrl+Shift+Z)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/85 hover:bg-white/10 disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            title="Save and verify every change"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[10px] font-bold transition ${
              saving ? 'bg-[#EE6330] text-white' : 'bg-emerald-600/90 text-white hover:bg-emerald-600'
            }`}
          >
            {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            {saving ? 'Saving' : 'Saved'}
          </button>
          {onCloseEdit && (
            <button
              type="button"
              onClick={onCloseEdit}
              title="Close editing and open the live site"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-white/10"
            >
              <X className="h-3 w-3" /> Close editing
            </button>
          )}
          <button
            type="button"
            onClick={() => setBareMenu((v) => !v)}
            title="More actions"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/80 hover:bg-white/10"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          {bareMenu && (
            <>
              <span className="h-4 w-px bg-white/20" />
              {savedAt && !saving && (
                <span className="inline-flex items-center gap-1 whitespace-nowrap px-1.5 text-[9px] font-semibold text-emerald-300">
                  <Check className="h-3 w-3" /> {savedAt}
                </span>
              )}
              {liveHref && (
                <a
                  href={liveHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-white/10"
                >
                  <ExternalLink className="h-3 w-3" /> View site
                </a>
              )}
              <button
                type="button"
                disabled={!!restoring}
                onClick={() => restoreTheme('all', 'The whole theme')}
                title="Undo every theme customisation on this client"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[10px] font-bold text-amber-200 hover:bg-white/10 disabled:opacity-50"
              >
                {restoring === 'all' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RotateCcw className="h-3 w-3" />
                )}{' '}
                Restore original theme
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-100 bg-[#FFFDF9] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[9px] font-black uppercase tracking-widest text-gray-400">Editing</span>
          <select
            value={tab}
            onChange={(e) => pickTab(e.target.value)}
            className="max-w-[220px] px-2 py-1 rounded-md border border-gray-200 bg-white text-[11px] font-bold text-[#1D2B4F] focus:outline-none focus:border-[#EE6330]"
          >
            {tabs.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
          <span className="hidden sm:inline text-[10px] text-gray-500 truncate">
            Visual Editor edits the live page — click anything to change it.
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {slug && (
            <a
              href={viewSrc || siteHref(website?.category || data?.category, slug)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 text-[10px] font-semibold text-gray-600"
            >
              <ExternalLink className="w-3 h-3" /> Preview
            </a>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setRestoreOpen((v) => !v)}
              title="Undo theme customisations back to the original design"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-orange-200 bg-white text-[10px] font-bold text-[#B45309] hover:bg-orange-50"
            >
              <RotateCcw className="w-3 h-3" /> Restore original
            </button>
            {restoreOpen && (
              <div className="absolute right-0 z-40 mt-1 w-60 rounded-xl border border-orange-200 bg-white p-1 shadow-xl">
                <p className="px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-gray-400">
                  Back to the shipped design
                </p>
                {/* What this site actually deleted — a blind "bring everything
                    back" cannot restore a photo or a page, so each row is listed. */}
                {(() => {
                  const rows = Array.isArray(data?.theme_controls?.removed_items)
                    ? data.theme_controls.removed_items
                    : [];
                  if (!rows.length) return null;
                  return (
                    <div className="mb-1 rounded-lg border border-amber-200 bg-amber-50/70 p-1">
                      <p className="px-1 pb-0.5 text-[9px] font-bold uppercase tracking-wide text-[#B45309]">
                        Removed ({rows.length})
                      </p>
                      <div className="max-h-40 space-y-0.5 overflow-y-auto">
                        {rows.map((entry, i) => {
                          const info = describeRemoval(entry);
                          return (
                            <div
                              key={entry.id || `${entry.kind}-${entry.path}-${entry.index}-${i}`}
                              className="flex items-center gap-1 rounded-md bg-white/70 px-1 py-0.5"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[10px] font-semibold text-[#1D2B4F]">
                                  {info.label}
                                </span>
                                <span className="block truncate text-[9px] text-gray-400">
                                  {[info.section, info.when].filter(Boolean).join(' • ')}
                                </span>
                              </span>
                              <button
                                type="button"
                                disabled={!!restoring}
                                onClick={() => restoreRemoval(entry)}
                                className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                Restore
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
                {RESTORE_SCOPES.map((row) => (
                  <button
                    key={row.scope}
                    type="button"
                    disabled={!!restoring}
                    onClick={() => restoreTheme(row.scope, row.label)}
                    className="flex w-full items-start gap-1.5 rounded-lg px-2 py-1.5 text-left hover:bg-[#FFF7ED] disabled:opacity-50"
                  >
                    {restoring === row.scope ? (
                      <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin" />
                    ) : (
                      <RotateCcw className="mt-0.5 h-3 w-3 shrink-0 text-[#EE6330]" />
                    )}
                    <span className="min-w-0">
                      <span className="block text-[11px] font-bold text-[#1D2B4F]">{row.label}</span>
                      <span className="block text-[9px] text-gray-400">{row.hint}</span>
                    </span>
                  </button>
                ))}
                <p className="px-2 pb-1 pt-0.5 text-[9px] text-gray-400">
                  Only this client changes — the shared theme stays as is.
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2B4F] text-white text-[10px] font-bold disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save all
          </button>
        </div>
      </div>

      {tab === 'inline' && (
        <div className="rounded-xl border border-orange-100 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-orange-100 bg-[#FFFDF9]">
            <p className="text-[10px] text-gray-600">
              Every <b>heading, label, button, name, phone, email and photo</b> is editable — click it on the page,
              type the new value and it goes live instantly. Use <b>Fields</b> in the toolbar to find an element.
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={reloadFrame}
                className="px-2 py-1 rounded-md border border-gray-200 text-[10px] font-semibold text-gray-600 hover:bg-gray-50"
              >
                Reload
              </button>
              {editSrc && (
                <a
                  href={viewSrc}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 text-[10px] font-semibold text-gray-600 hover:bg-gray-50"
                >
                  <ExternalLink className="w-3 h-3" /> Open site
                </a>
              )}
            </div>
          </div>
          {editSrc ? (
            <iframe
              ref={frameRef}
              src={editSrc}
              title="Visual website editor"
              className="w-full bg-white block"
              style={{ height: 'calc(100vh - 190px)', minHeight: 520 }}
            />
          ) : (
            <div className="py-10 text-center text-xs text-gray-400">
              Publish this client's website first — the visual editor edits the live page.
            </div>
          )}
        </div>
      )}

      {tab === 'home' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title="Brand">
            <Text label={copy.entityField} value={data.brand_name} onChange={(v) => set('brand_name', v)} placeholder={copy.entityPlaceholder} />
            <Text label="Tagline" value={data.tagline} onChange={(v) => set('tagline', v)} />
            {copy.edu && (
              <Text label="Board" value={data.board} onChange={(v) => set('board', v)} hint="CBSE, ICSE, IB…" />
            )}
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Text label="Logo URL" value={data.logo_url} onChange={(v) => set('logo_url', v)} />
              </div>
              <label className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-orange-200 text-[10px] font-semibold text-[#EE6330] cursor-pointer">
                {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />} Upload
                <input type="file" accept="image/*" className="hidden" onChange={(e) => uploadLogo(e.target.files?.[0])} />
              </label>
            </div>
            {data.logo_url && (
              <img src={resolveMediaUrl(data.logo_url)} alt="logo" className="h-10 object-contain" />
            )}
          </Card>
          <Card title="Home hero">
            <Text label="Hero title" value={data.hero_title} onChange={(v) => set('hero_title', v)} placeholder={copy.heroPlaceholder} />
            <Text label="Hero subtitle" value={data.hero_subtitle} onChange={(v) => set('hero_subtitle', v)} rows={3} placeholder={data.about_description || 'Shown under the hero headline'} />
            <Text label={copy.edu ? 'Years of excellence' : 'Years in business'} value={data.years_excellence} onChange={(v) => set('years_excellence', v)} />
          </Card>
        </div>
      )}

      {tab === 'about' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title={copy.aboutTitle}>
            <Text label="About title" value={data.about_title} onChange={(v) => set('about_title', v)} />
            <Text label="About description" value={data.about_description} onChange={(v) => set('about_description', v)} rows={6} />
          </Card>
          <Card title={copy.edu ? `${copy.leader} & affiliation` : `${copy.leader} & credibility`}>
            <Text label="Leader name" value={data.leader_name} onChange={(v) => set('leader_name', v)} placeholder={copy.leaderRole} />
            <div className="grid grid-cols-2 gap-2">
              <Text label="Designation" value={data.leader_designation} onChange={(v) => set('leader_designation', v)} placeholder={copy.leaderRole} />
              <Text label="Experience" value={data.leader_experience} onChange={(v) => set('leader_experience', v)} placeholder={copy.leaderExpPlaceholder} />
            </div>
            <Text label={copy.messageLabel} value={data.principal_message} onChange={(v) => set('principal_message', v)} rows={5} />
            <Text label="Short leadership quote" value={data.leader_quote} onChange={(v) => set('leader_quote', v)} placeholder="One inspirational line" />
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Text label="Leader photo URL" value={data.leader_photo_url} onChange={(v) => set('leader_photo_url', v)} />
              </div>
              <label className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-orange-200 text-[10px] font-semibold text-[#EE6330] cursor-pointer">
                {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />} Upload
                <input type="file" accept="image/*" className="hidden" onChange={(e) => uploadLeader(e.target.files?.[0])} />
              </label>
            </div>
            {data.leader_photo_url && (
              <img src={resolveMediaUrl(data.leader_photo_url)} alt="leader" className="w-16 h-16 rounded-full object-cover" />
            )}
            <Text
              label="Review section label"
              value={data.review_label}
              onChange={(v) => set('review_label', v)}
              placeholder={copy.reviewsAudience}
            />
            {copy.edu && (
              <div className="grid grid-cols-2 gap-2">
                <Text label="Affiliation no." value={data.affiliation_no} onChange={(v) => set('affiliation_no', v)} />
                <Text label="School code" value={data.school_code} onChange={(v) => set('school_code', v)} />
              </div>
            )}
            {!copy.edu && (
              <Text
                label="Certifications / licences"
                value={data.affiliation_no}
                onChange={(v) => set('affiliation_no', v)}
                placeholder="e.g. CPA, ISO 9001, RERA, NABL"
              />
            )}
          </Card>
        </div>
      )}

      {(tab === 'academics' || tab.startsWith('cat:')) && (
        <Card
          title={`${tab.startsWith('cat:') ? tab.slice(4) : copy.servicesPlural} (${
            (data.programs || []).filter(
              (p) => String(p.title || '').trim() && (!tab.startsWith('cat:') || String(p.category || '').trim() === tab.slice(4))
            ).length
          })`}
        >
          {!tab.startsWith('cat:') && (
          <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg border border-dashed border-[#EE6330]/40 bg-[#EE6330]/5">
            <input
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCategory();
                }
              }}
              placeholder={`New category — ${copy.categoryPlaceholder}`}
              maxLength={60}
              className="flex-1 min-w-[200px] px-2 py-1.5 text-xs border border-gray-300 rounded-md bg-white"
            />
            <button
              type="button"
              onClick={addCategory}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#EE6330] text-white text-[10px] font-bold"
            >
              <Plus className="w-3 h-3" /> {copy.addCategory}
            </button>
          </div>
          )}

          {programmeGroups.length === 0 && <p className="text-[11px] text-gray-400">{copy.emptyCategories}</p>}

          <div className="space-y-3">
            {programmeGroups
              .filter((group) => !tab.startsWith('cat:') || group.name === tab.slice(4))
              .map((group) => (
              <div key={group.name || '__general'} className="rounded-lg border border-gray-200 overflow-hidden">
                <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 bg-gray-50 border-b border-gray-200">
                  <span className="w-1 h-4 rounded-full bg-[#EE6330]" />
                  <input
                    value={group.name}
                    onChange={(e) => renameCategory(group.name, e.target.value)}
                    placeholder={copy.categoryFallback}
                    maxLength={60}
                    className="flex-1 min-w-[140px] px-1.5 py-1 text-[10px] font-bold uppercase tracking-wide text-gray-700 bg-transparent border border-transparent hover:border-gray-200 focus:border-gray-300 rounded"
                  />
                  <span className="text-[10px] text-gray-400">{group.rows.filter(({ p }) => String(p.title || '').trim()).length}</span>
                  <button
                    type="button"
                    onClick={() => programs.add({ title: '', description: '', category: group.name, meta: '' })}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-300 bg-white text-[10px] font-bold text-gray-700 hover:bg-gray-50"
                  >
                    <Plus className="w-3 h-3" /> {copy.addItem}
                  </button>
                  {group.name && (
                    <button
                      type="button"
                      onClick={() => removeCategory(group.name)}
                      title="Remove category (services move to General)"
                      className="p-1 rounded-md text-gray-400 hover:text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="p-2 space-y-1.5">
                  {group.rows.length === 0 && <p className="text-[10px] text-gray-400 px-1">{copy.emptyItems}</p>}
                  {group.rows.map(({ p, idx }) => (
                    <RowShell
                      key={idx}
                      onUp={() => programs.move(idx, -1)}
                      onDown={() => programs.move(idx, 1)}
                      onDelete={() => programs.remove(idx)}
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <Text label={copy.serviceName} value={p.title} onChange={(v) => programs.patch(idx, { title: v })} />
                        <Text label="Price / duration" value={p.meta} onChange={(v) => programs.patch(idx, { meta: v })} placeholder={copy.serviceMetaPlaceholder} />
                      </div>
                      <Text label="Description" value={p.description} onChange={(v) => programs.patch(idx, { description: v })} rows={2} />
                    </RowShell>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <p className="text-[10px] text-gray-400">{copy.catalogueHint}</p>
        </Card>
      )}

      {tab === 'admissions' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title={copy.admissionsField}>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => set('admissions_open', !data.admissions_open)}
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold ${
                  data.admissions_open ? 'bg-emerald-600 text-white' : 'border border-gray-300 text-gray-500'
                }`}
              >
                {data.admissions_open ? copy.admissionsOpen : copy.admissionsClosed}
              </button>
              {copy.edu && (
                <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-gray-500">
                  <input
                    type="checkbox"
                    checked={data.transport_available}
                    onChange={(e) => set('transport_available', e.target.checked)}
                    className="accent-[#EE6330]"
                  />
                  Transport available
                </label>
              )}
            </div>
            <Text label={copy.sessionLabel} value={data.admission_session} onChange={(v) => set('admission_session', v)} />
            {copy.edu && (
              <Text
                label={copy.id === 'school' ? 'Classes offered' : 'Programmes offered'}
                value={data.classes_offered}
                onChange={(v) => set('classes_offered', v)}
              />
            )}
            <Text label={copy.edu ? 'Admission fee note' : 'Pricing / fee note'} value={data.admission_fee_note} onChange={(v) => set('admission_fee_note', v)} />
            <Text label={copy.admissionsNotice} value={data.admission_notice} onChange={(v) => set('admission_notice', v)} rows={3} />
          </Card>
          {copy.edu && (
            <Card title="Transport note">
              <Text label="Transport note" value={data.transport_note} onChange={(v) => set('transport_note', v)} rows={3} />
            </Card>
          )}
          {!copy.edu && (
            <Card title="Lead form">
              <p className="text-[10px] text-gray-400">
                The enquiry form asks for name, phone, email and a short message, and drops every lead into this
                client's enquiries list. Edit the form heading in “Navbar &amp; Texts”.
              </p>
            </Card>
          )}
        </div>
      )}

      {tab === 'gallery' && (
        <div className="space-y-3">
          <Card
            title={`Photos (${data.photos.length})`}
            action={
              <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold cursor-pointer">
                {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <ImagePlus className="w-3 h-3" />} Upload
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => uploadPhotos(e.target.files)} />
              </label>
            }
          >
            {data.photos.length === 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] text-gray-500">
                  No uploads yet — this client's {copy.galleryItemPlural.toLowerCase()} section shows these
                  category photos until you upload your own.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {stockGallery.map((s) => (
                    <div key={s.key} className="rounded-lg border border-dashed border-gray-200 overflow-hidden">
                      <div className="relative">
                        <img src={s.url} alt={s.label} className="w-full h-16 object-cover" />
                        <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-white/90 text-[7px] font-bold uppercase text-gray-600">
                          Stock
                        </span>
                      </div>
                      <p className="px-1.5 py-1 text-[8px] text-gray-500 truncate" title={s.label}>{s.label}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {data.photos.map((p, idx) => (
                <div key={idx} className="rounded-lg border border-gray-200 overflow-hidden">
                  <img src={resolveMediaUrl(p.url)} alt={p.caption || 'photo'} className="w-full h-20 object-cover" />
                  <div className="p-1.5 space-y-1">
                    <input
                      value={p.caption || ''}
                      onChange={(e) => photos.patch(idx, { caption: e.target.value })}
                      placeholder="Caption"
                      className="w-full px-1.5 py-1 text-[10px] border border-gray-200 rounded"
                    />
                    <div className="flex items-center justify-between">
                      <button type="button" onClick={() => photos.move(idx, -1)} className="text-gray-400 hover:text-gray-700">
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => photos.move(idx, 1)} className="text-gray-400 hover:text-gray-700">
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => photos.remove(idx)} className="text-red-400 hover:text-red-600">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card
            title={`${copy.galleryItemPlural} (${data.gallery.length})`}
            action={
              <button
                type="button"
                onClick={() => gallery.add({ student_name: '', class_or_batch: '', achievement: '', category: '', quote: '', photo_url: '' })}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold"
              >
                <Plus className="w-3 h-3" /> Add card
              </button>
            }
          >
            {data.gallery.length === 0 && <p className="text-[11px] text-gray-400">No {copy.galleryItem.toLowerCase()} cards.</p>}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
              {data.gallery.map((g, idx) => (
                <RowShell
                  key={idx}
                  onUp={() => gallery.move(idx, -1)}
                  onDown={() => gallery.move(idx, 1)}
                  onDelete={() => gallery.remove(idx)}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <Text label={copy.galleryName} value={g.student_name} onChange={(v) => gallery.patch(idx, { student_name: v })} />
                    <Text label={copy.galleryCategory} value={g.category} onChange={(v) => gallery.patch(idx, { category: v })} hint={copy.galleryCategoryHint} />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Text label={copy.galleryBatch} value={g.class_or_batch} onChange={(v) => gallery.patch(idx, { class_or_batch: v })} />
                    <Text label={copy.galleryAchievement} value={g.achievement} onChange={(v) => gallery.patch(idx, { achievement: v })} />
                  </div>
                  <Text label={copy.achieverQuote} value={g.quote} onChange={(v) => gallery.patch(idx, { quote: v })} rows={2} />
                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <Text label="Photo URL" value={g.photo_url} onChange={(v) => gallery.patch(idx, { photo_url: v })} />
                    </div>
                    <label className="shrink-0 inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-orange-200 text-[10px] font-semibold text-[#EE6330] cursor-pointer">
                      {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />} Photo
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setUploading(true);
                          try {
                            const fd = new FormData();
                            fd.append('file', file);
                            const res = await apiFetch('/media/website-image', { method: 'POST', body: fd });
                            gallery.patch(idx, { photo_url: res.url });
                            toast.success('Photo attached — remember to Save');
                          } catch (err) {
                            toast.error(err.message || 'Photo upload failed');
                          } finally {
                            setUploading(false);
                          }
                        }}
                      />
                    </label>
                  </div>
                  {g.photo_url ? (
                    <img src={resolveMediaUrl(g.photo_url)} alt={g.student_name || 'card'} className="w-full h-20 object-cover rounded" />
                  ) : (
                    <div className="w-full h-20 rounded bg-gray-100 flex items-center justify-center text-[9px] text-gray-400">
                      No photo — the site shows a category stock photo
                    </div>
                  )}
                </RowShell>
              ))}
            </div>
          </Card>

          <Card
            title={`Videos (${data.videos.length})`}
            action={
              <button
                type="button"
                onClick={() => videos.add({ url: '', title: '' })}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#EE6330] text-white text-[10px] font-bold"
              >
                <Video className="w-3 h-3" /> Add video
              </button>
            }
          >
            {data.videos.length === 0 && <p className="text-[11px] text-gray-400">No videos yet — use YouTube / Facebook / Instagram links.</p>}
            <div className="space-y-1.5">
              {data.videos.map((v, idx) => (
                <RowShell key={idx} onUp={() => videos.move(idx, -1)} onDown={() => videos.move(idx, 1)} onDelete={() => videos.remove(idx)}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <Text label="Video URL" value={v.url} onChange={(val) => videos.patch(idx, { url: val })} />
                    <Text label="Title" value={v.title} onChange={(val) => videos.patch(idx, { title: val })} />
                  </div>
                </RowShell>
              ))}
            </div>
          </Card>

          {/* FAQs are edited in their own tab, labelled from the theme. */}
        </div>
      )}

      {tab === 'faq' && faqsCard}

      {tab === 'contact' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card title="Contact page">
            <div className="grid grid-cols-2 gap-2">
              <Text label="Phone" value={data.phone} onChange={(v) => set('phone', v)} />
              <Text label="WhatsApp" value={data.whatsapp} onChange={(v) => set('whatsapp', v)} />
            </div>
            <Text label="Email" value={data.email} onChange={(v) => set('email', v)} />
            <Text label="Address" value={data.address} onChange={(v) => set('address', v)} rows={2} />
            <div className="grid grid-cols-2 gap-2">
              <Text label="City" value={data.city} onChange={(v) => set('city', v)} />
              <Text label={copy.hoursLabel} value={data.school_hours} onChange={(v) => set('school_hours', v)} />
            </div>
            <Text label="Google Maps URL" value={data.google_maps_url} onChange={(v) => set('google_maps_url', v)} />
          </Card>
          <Card title="Footer social links">
            <div className="grid grid-cols-2 gap-2">
              {SOCIAL_KEYS.map((k) => (
                <Text
                  key={k}
                  label={k}
                  value={data.social?.[k] || ''}
                  onChange={(v) => set('social', { ...(data.social || {}), [k]: v })}
                />
              ))}
            </div>
            <p className="text-[9px] text-gray-400">
              These links, the address, phone and email power the footer on every theme.
            </p>
          </Card>
        </div>
      )}

      {tab === 'images' && (
        <Card title={`${copy.imageHint ? 'Images & banners' : 'Images'} — ${copy.label || copy.entity}`}>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[9px] text-gray-400">
              {copy.imageHint} Every slot below shows the photo this client's site renders today.
            </p>
            {Object.keys(data.theme_images || {}).length > 0 && (
              <button
                type="button"
                disabled={!!restoring}
                onClick={() => restoreTheme('images', 'Original images')}
                className="inline-flex items-center gap-1 rounded-md border border-orange-200 px-2 py-1 text-[10px] font-bold text-[#B45309] hover:bg-orange-50 disabled:opacity-50"
              >
                {restoring === 'images' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RotateCcw className="h-3 w-3" />
                )}
                Restore all original images
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {imageSlots.map((slot) => {
              const url = data.theme_images?.[slot.key] || '';
              const shown = url ? resolveMediaUrl(url) : themeStock[slot.key] || slot.defaultUrl;
              return (
                <div key={slot.key} className="rounded-lg border border-gray-200 p-2 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold text-gray-700 truncate">{slot.label}</span>
                      <span className="block text-[9px] text-gray-400 truncate">{slot.usedIn}</span>
                    </div>
                    <label className="shrink-0 inline-flex items-center gap-1 px-1.5 py-1 rounded-md border border-orange-200 text-[9px] font-semibold text-[#EE6330] cursor-pointer">
                      {uploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />} Upload
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => uploadThemeImage(slot.key, e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <div className="relative">
                    <img src={shown} alt={slot.label} className="w-full h-24 object-cover rounded" />
                    <span
                      className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wide ${
                        url ? 'bg-emerald-600 text-white' : 'bg-white/90 text-gray-600'
                      }`}
                    >
                      {url ? 'Custom' : 'Stock photo'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      value={url}
                      placeholder="Image URL (optional)"
                      onChange={(e) => set('theme_images', { ...(data.theme_images || {}), [slot.key]: e.target.value })}
                      className="flex-1 px-2 py-1 text-[10px] border border-gray-200 rounded-md"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...(data.theme_images || {}) };
                        delete next[slot.key];
                        set('theme_images', next);
                      }}
                      disabled={!url}
                      className="p-1 text-red-400 hover:text-red-600 disabled:opacity-30"
                      title="Reset to stock photo"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <span className="block text-[9px] text-gray-400">{slot.recommended}</span>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === 'nav' && <AdminThemeContentPanel schoolId={schoolId} website={website} scope={scope} />}
    </div>
  );
}
