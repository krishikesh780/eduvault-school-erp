import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Loader2, Pencil } from 'lucide-react';
import AdminSitePagesEditor from '../components/AdminSitePagesEditor';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { siteHref } from '../lib/siteRoutes';

// Client website "View" tab — a 1:1 copy of the Website Themes → View flow:
//   1. Opens the client's real website full-screen in its own browser tab.
//   2. A floating Edit button sits in the bottom-right corner.
//   3. Edit reveals every editing panel (pages, texts, images, contact) in the
//      same tab, and Save all writes through the client's own site-content API.
export default function AdminClientSiteEditorPage() {
  const { schoolId } = useParams();
  const [searchParams] = useSearchParams();
  const { school, loading, hasPermission } = useAuth();
  const [website, setWebsite] = useState(null);
  const [error, setError] = useState('');
  const [previewLink, setPreviewLink] = useState('');
  const [editing, setEditing] = useState(searchParams.get('edit') === '1');

  useEffect(() => {
    if (!schoolId || !school) return undefined;
    let alive = true;
    setWebsite(null);
    setError('');
    apiFetch(`/website/admin/clients/${schoolId}/site-content`)
      .then((res) => {
        if (alive) setWebsite(res?.website || {});
      })
      .catch((err) => {
        if (alive) setError(err?.message || 'Could not load this client website.');
      });
    // Unpublished sites are hidden from /public/school/{slug} (404). A short
    // lived preview token is how Super Admin inspects a site before it goes live.
    apiFetch(`/website/admin/clients/${schoolId}/ai-builder/preview-token`)
      .then((res) => {
        if (alive && res?.token) setPreviewLink(`preview_token=${encodeURIComponent(res.token)}`);
      })
      .catch(() => {
        if (alive) setPreviewLink('');
      });
    return () => {
      alive = false;
    };
  }, [schoolId, school]);

  const previewTheme = searchParams.get('preview_theme') || '';
  const previewToken = searchParams.get('preview_token') || '';
  // Draft sites only render with the admin preview token — the inline editor's
  // iframe needs the same token or it shows "Website Not Found".
  const frameToken = useMemo(
    () => previewToken || new URLSearchParams(previewLink).get('preview_token') || '',
    [previewToken, previewLink]
  );
  const liveSrc = useMemo(() => {
    if (!website?.slug) return '';
    const base = siteHref(website.category || website.business_category, website.slug);
    const q = new URLSearchParams();
    if (previewTheme) q.set('preview_theme', previewTheme);
    // An unpublished site must be opened with the admin preview token, or the
    // public route answers 404 ("Website Not Found").
    const token = previewToken || (!website.is_published ? previewLink : '');
    if (token) {
      if (previewToken) {
        q.set('preview_token', previewToken);
      } else {
        const params = new URLSearchParams(token);
        params.forEach((value, key) => q.set(key, value));
      }
      q.set('own', '1');
    }
    const qs = q.toString();
    return qs ? `${base}?${qs}` : base;
  }, [website?.slug, website?.category, website?.business_category, website?.is_published, previewTheme, previewToken, previewLink]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-sm text-gray-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Checking your session…
      </div>
    );
  }
  if (!school) return <Navigate to="/login" replace />;
  if (!hasPermission('platform.websites.manage')) return <Navigate to="/dashboard" replace />;
  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-white text-sm text-gray-500">
        <p>{error}</p>
        <Link to="/admin/clients" className="font-semibold text-[#EE6330]">
          Back to Clients
        </Link>
      </div>
    );
  }
  if (!website) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white text-sm text-gray-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading client website…
      </div>
    );
  }

  // ── Editing mode: the site itself + the floating editor pill (theme-preview UI)
  if (editing) {
    return (
      <AdminSitePagesEditor
        schoolId={schoolId}
        website={website}
        bare
        previewToken={frameToken}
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
        title={website.brand_name || 'Client website'}
        className="block h-screen w-full border-0 bg-white"
      />
      <div className="fixed bottom-4 right-4 z-50 flex items-center gap-1 rounded-full bg-[#EE6330] p-1 shadow-xl">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-black/10"
        >
          <Pencil className="h-3.5 w-3.5" /> Edit
        </button>
        <span className="h-4 w-px bg-white/30" />
        <Link
          to="/admin/clients"
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[10px] font-bold text-white/90 hover:bg-black/10"
        >
          <ArrowLeft className="h-3 w-3" /> Clients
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
