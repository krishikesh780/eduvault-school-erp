import React, { useState } from 'react';
import { FlaskConical, LogOut, ShieldCheck, X } from 'lucide-react';
import { clearPreview } from '../../lib/previewSession';

/**
 * Sticky "you are in a sandbox tenant" strip.
 *
 * Shown on every tenant page while a preview session is active, so nobody can
 * mistake QA data for a real client's, and there is always a one-click way back
 * to the admin console. Exit does a full reload: that re-reads the platform
 * owner's own token from localStorage and restores the admin shell.
 */
export default function PreviewBanner({ preview }) {
  const [leaving, setLeaving] = useState(false);
  if (!preview?.token) return null;

  function exit() {
    setLeaving(true);
    const moduleKey = preview.module_key || '';
    clearPreview();
    window.location.replace(moduleKey ? `/admin/plugins/${moduleKey}` : '/admin/plugins');
  }

  return (
    <div className="sticky top-14 z-20 border-b border-amber-300/60 bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50">
      <div className="px-4 py-1.5 flex items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 shrink-0 rounded-full bg-[#1D2B4F] px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-white">
          <FlaskConical className="w-3 h-3" /> Sandbox preview
        </span>
        <span className="text-[11px] font-semibold text-[#1D2B4F] truncate">
          {preview.category_label || 'QA tenant'}
        </span>
        <span className="hidden sm:inline text-[10px] text-amber-800/80 truncate">
          {preview.school_name} · you are signed in as the client, not as the Super Admin
        </span>
        <span className="hidden md:inline-flex items-center gap-1 shrink-0 rounded bg-white/70 px-1.5 py-0.5 text-[9px] font-semibold text-amber-900">
          <ShieldCheck className="w-3 h-3" /> QA data only
        </span>
        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={exit}
            disabled={leaving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D2B4F] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#111C3A] disabled:opacity-60"
          >
            {leaving ? <X className="w-3 h-3" /> : <LogOut className="w-3 h-3" />}
            Exit preview
          </button>
        </div>
      </div>
    </div>
  );
}
