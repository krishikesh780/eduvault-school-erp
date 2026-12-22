import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Loader2, ShieldAlert, TriangleAlert } from 'lucide-react';
import { getAdminToken } from '../api/client';
import { startPreview } from '../lib/previewSession';

/**
 * Bootstraps "run this module exactly like a client".
 *
 * Lives outside <Protected> on purpose: it must not mount the admin shell or
 * the admin sidebar. It mints a sandbox token with the platform owner's own
 * token, stores it in this tab's sessionStorage, then hard-navigates to the
 * real tenant route so the whole tenant app hydrates against the sandbox.
 */
export default function PluginPreviewStartPage() {
  const { moduleKey, category: categoryParam } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const started = useRef(false);
  const category = (categoryParam || search.get('category') || '').trim();
  const verticalLaunch = Boolean(categoryParam) && !moduleKey;

  useEffect(() => {
    if (started.current) return; // React dev double-mount guard
    started.current = true;

    const admin = getAdminToken();
    if (!admin) {
      navigate('/login', { replace: true });
      return;
    }

    (async () => {
      try {
        const url = verticalLaunch
          ? `/api/v1/plugins/admin/sandbox/${encodeURIComponent(category)}/token`
          : `/api/v1/plugins/admin/registry/${encodeURIComponent(moduleKey)}/sandbox/token${
              category ? `?category=${encodeURIComponent(category)}` : ''
            }`;
        const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${admin}` } });
        if (!res.ok) {
          let msg = `Could not open the tenant preview (${res.status}).`;
          try {
            const err = await res.json();
            const detail = err?.detail;
            msg = (detail && typeof detail === 'object' ? detail.message : detail) || err?.message || msg;
          } catch {}
          throw new Error(msg);
        }
        const data = await res.json();
        const session = startPreview({
          ...data,
          module_key: data.module_key || moduleKey || 'overview',
        });
        // Full reload: guarantees AuthProvider reads the sandbox token from
        // scratch, with no admin state carried into the tenant shell.
        window.location.replace(session.tenant_path);
      } catch (err) {
        setError(err.message || 'Could not open the tenant preview.');
      }
    })();
  }, [moduleKey, category, verticalLaunch, navigate]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-rose-200 bg-white p-6 text-center">
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <h1 className="mt-3 text-sm font-bold text-[#1D2B4F]">Preview blocked</h1>
          <p className="mt-1 text-xs text-gray-500">{error}</p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3.5 py-2 rounded-xl border border-orange-200 bg-orange-50 text-xs font-bold text-[#B4501F] hover:bg-orange-100"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() =>
                navigate(verticalLaunch ? '/admin/plugins' : `/admin/plugins/${moduleKey}`, { replace: true })
              }
              className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-[#1D2B4F] hover:bg-gray-50"
            >
              Back to plugin
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-sm w-full rounded-2xl border border-orange-100 bg-white p-6 text-center">
        <div className="w-11 h-11 rounded-2xl bg-orange-50 text-[#EE6330] flex items-center justify-center mx-auto">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
        <h1 className="mt-3 text-sm font-bold text-[#1D2B4F]">Opening the client app…</h1>
        <p className="mt-1 text-xs text-gray-500">
          Signing this tab in as the <b>{verticalLaunch ? category : moduleKey}</b> sandbox tenant. Your admin
          session stays untouched.
        </p>
        <div className="mt-3 inline-flex items-center gap-1.5 text-[10px] text-amber-700 bg-amber-50 px-2 py-1 rounded-lg">
          <TriangleAlert className="w-3 h-3" /> QA data only — real clients are never written to
        </div>
      </div>
    </div>
  );
}
