import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { apiFetch } from '../api/client';
import { PageSkeleton } from '../components/ui/Loading';

export default function PreviewPage() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    apiFetch('/website/ai/builder/preview-token')
      .then((res) => {
        if (alive) setInfo(res);
      })
      .catch((err) => {
        if (alive) setError(err.message || 'Could not open the preview.');
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      <div className="h-12 shrink-0 bg-[#111C3A] text-white flex items-center justify-between px-4">
        <Link to="/ai-website-builder" className="inline-flex items-center gap-1.5 text-xs font-bold hover:text-white/80">
          <ArrowLeft className="w-4 h-4" /> Back to review
        </Link>
        <span className="text-[11px] text-white/70">Live draft preview · updates as you edit</span>
        {info?.preview_url && (
          <a
            href={info.preview_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-bold hover:text-white/80"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open raw
          </a>
        )}
      </div>

      {error ? (
        <div className="flex-1 flex items-center justify-center text-sm text-rose-600">{error}</div>
      ) : !info?.preview_url ? (
        <div className="flex-1 overflow-auto bg-slate-50 p-4">
          <PageSkeleton variant="site" />
        </div>
      ) : (
        <iframe
          src={info.preview_url}
          title="Full website preview"
          className="flex-1 w-full border-0 bg-white"
        />
      )}
    </div>
  );
}
