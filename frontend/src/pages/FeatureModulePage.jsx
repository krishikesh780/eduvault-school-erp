import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Construction, LayoutGrid, Sparkles } from 'lucide-react';
import { apiFetch } from '../api/client';
import { resolveFeatureIcon } from '../lib/featureIcons';
import { PageSkeleton } from '../components/ui/Loading';

export default function FeatureModulePage() {
  const { moduleKey } = useParams();
  const [module, setModule] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    apiFetch('/features/my')
      .then((res) => {
        if (!alive) return;
        setModule((res?.modules || []).find((m) => m.module_key === moduleKey) || null);
      })
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [moduleKey]);

  const Icon = resolveFeatureIcon(module?.icon);

  if (loading) {
    return <PageSkeleton variant="panel" />;
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 flex items-start gap-4">
        <div className="w-11 h-11 rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-bold text-slate-900">{module?.label || 'New Module'}</h1>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600">
              {(module?.group_label || 'Campus').toUpperCase()}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {module?.description || 'This module is enabled by your Super Admin and is ready to be built out.'}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
          <Construction className="w-6 h-6" />
        </div>
        <div>
          <div className="text-sm font-bold text-slate-900 flex items-center justify-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-500" /> Module activated
          </div>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            This feature was added from the Super Admin Feature Control. Its data screens will appear here as
            soon as they are wired up — the sidebar entry is already live for your school.
          </p>
        </div>
        <div className="text-[11px] font-mono text-slate-400">/module/{moduleKey}</div>
      </div>

      <Link
        to="/dashboard"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Overview
      </Link>
    </div>
  );
}
