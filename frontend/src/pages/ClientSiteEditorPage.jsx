import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Pencil } from 'lucide-react';
import AdminSitePagesEditor from '../components/AdminSitePagesEditor';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { siteHref } from '../lib/siteRoutes';
import { PageSkeleton } from '../components/ui/Loading';

// Client twin of AdminClientSiteEditorPage — the exact Website Themes -> View -> Edit
// flow the Super Admin uses:
//   1. Opens the client's own website full-screen (in the chosen design).
//   2. A floating Edit pill unlocks every editing panel in the same tab.
//   3. Save writes through the client's own site-content API (tenant guarded).
export default function ClientSiteEditorPage() {
  const [searchParams] = useSearchParams();
  const { school, loading } = useAuth();
  const [website, setWebsite] = useState(null);
  const [error, setError] = useState('');
  const [entitlements, setEntitlements] = useState(null);
  const [editing, setEditing] = useState(searchParams.get('edit') !== '0');
  const previewTheme = searchParams.get('theme') || '';

  useEffect(() => {
    let alive = true;
    apiFetch('/website/me/site-content')
      .then((res) => {
        if (alive) setWebsite(res?.website || {});
      })
      .catch((err) => {
        if (alive) setError(err?.message || 'Could not load your website.');
      });
    apiFetch('/billing/me/entitlements')
      .then((res) => {
        if (alive) setEntitlements(res || null);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, []);

  // Advanced site editor is a paid capability; the backend rejects writes too.
  const siteEditorOn = entitlements ? Boolean(entitlements?.features?.site_editor) : true;

  const liveSrc = useMemo(() => {
    if (!website?.slug) return '';
    const base = siteHref(
      website.category || website.business_category || school?.business_category,
      website.slug
    );
    const q = new URLSearchParams();
    if (previewTheme) {
      q.set('preview_theme', previewTheme);
      // `own=1` keeps the tenant's real content while previewing another design.
      q.set('own', '1');
    }
    const qs = q.toString();
    return qs ? `${base}?${qs}` : base;
  }, [website?.slug, website?.category, website?.business_category, previewTheme, school?.business_category]);

  if (loading) {
    return <PageSkeleton variant="site" />;
  }
  if (!school) return <Navigate to="/login" replace />;
  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white text-sm text-gray-500">
        <p>{error}</p>
        <Link to="/website-setup?tab=manage" className="font-semibold text-brand-700">
          Back to My Website
        </Link>
      </div>
    );
  }
  if (!website) {
    return <PageSkeleton variant="site" />;
  }
  if (!siteEditorOn) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white px-6 text-center text-sm text-gray-600">
        <p className="font-semibold text-gray-900">Advanced site editor is not in your plan</p>
        <p className="max-w-md text-xs text-gray-500">
          {entitlements?.plan?.name ? `Your ${entitlements.plan.name} plan` : 'Your current plan'} includes the website
          builder and every design. Editing pages, photos, gallery and reviews needs the Growth plan.
        </p>
        <div className="flex items-center gap-2">
          <Link
            to="/website-setup?tab=manage"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to My Website
          </Link>
          <Link
            to="/#pricing"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
          >
            View plans
          </Link>
        </div>
      </div>
    );
  }
  if (!website.is_published || !website.slug) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white px-6 text-center text-sm text-gray-600">
        <p className="font-semibold text-gray-900">Publish your website first</p>
        <p className="max-w-md text-xs text-gray-500">
          The visual editor edits your live pages. Publish once from My Website, then every design opens here for
          editing.
        </p>
        <Link
          to="/website-setup?tab=manage"
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Website
        </Link>
      </div>
    );
  }

  // ── Editing mode: the site itself + the floating editor pill (theme-preview UI)
  if (editing) {
    return (
      <AdminSitePagesEditor
        scope="client"
        bare
        website={website}
        previewTheme={previewTheme}
        onCloseEdit={() => setEditing(false)}
        onSaved={(next) => {
          if (!next) return;
          setWebsite((prev) => ({ ...prev, ...next }));
        }}
      />
    );
  }

  // ── View mode: the real website, edge to edge, with the floating Edit pill ──
  return (
    <div className="min-h-screen bg-white">
      <iframe
        src={liveSrc}
        title={website.brand_name || 'My website'}
        className="block h-screen w-full border-0 bg-white"
      />
      <div className="fixed bottom-4 right-4 z-50 flex items-center gap-1 rounded-full bg-brand-600 p-1 shadow-xl">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-black/10"
        >
          <Pencil className="h-3.5 w-3.5" /> Edit
        </button>
        <span className="h-4 w-px bg-white/30" />
        <Link
          to="/website-setup?tab=manage"
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white/90 hover:bg-black/10"
        >
          <ArrowLeft className="h-3 w-3" /> My Website
        </Link>
        <a
          href={liveSrc}
          target="_blank"
          rel="noreferrer"
          title="Open in a new tab"
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-white/80 hover:bg-black/10"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </div>
  );
}
