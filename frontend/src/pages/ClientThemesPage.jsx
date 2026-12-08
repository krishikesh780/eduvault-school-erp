import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Palette, Sparkles } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import WebsiteThemeGallery from '../components/WebsiteThemeGallery';
import { resolveThemeHex } from '../lib/brandTheme';
import { siteHref } from '../lib/siteRoutes';
import { SkeletonCards, SkeletonLine } from '../components/ui/Loading';

// Client surface #2: pick a design. Mirrors the Super Admin Themes console
// (search + industry filter + live card grid) without any platform controls.
export default function ClientThemesPage() {
  const { school } = useAuth();
  const [site, setSite] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    apiFetch('/website/me')
      .then((res) => alive && setSite(res))
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const theme = site?.theme_color || 'emerald';
  const hex = site?.theme_swatch || resolveThemeHex(theme);
  const label = site?.theme_label || theme;
  const liveHref = site?.slug
    ? site?.public_path || siteHref(site?.category || school?.business_category, site.slug)
    : '';

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto space-y-3 pb-10">
      <div className="rounded-2xl bg-gradient-to-r from-[#111C3A] via-[#1E3A8A] to-[#7C2D12] text-white p-3 sm:p-4 shadow-lg">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 flex items-center gap-1.5 text-sm sm:text-lg font-black tracking-tight">
            <Palette className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0" />
            <span className="truncate">All designs</span>
          </h1>

          <div className="ml-auto flex items-center gap-1.5">
            <Link
              to="/website-setup?tab=ai"
              className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2.5 py-1.5 text-[10px] sm:text-[11px] font-bold hover:bg-white/20"
            >
              <Sparkles className="w-3 h-3 text-amber-300" /> Let AI write it
            </Link>
            <Link
              to="/website-setup"
              className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2.5 py-1.5 text-[10px] sm:text-[11px] font-bold hover:bg-white/20"
            >
              <ArrowLeft className="w-3 h-3" /> My Website
            </Link>
            {liveHref && site?.is_published && (
              <a
                href={liveHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/20 px-2.5 py-1.5 text-[10px] sm:text-[11px] font-bold hover:bg-white/20"
              >
                <ExternalLink className="w-3 h-3" /> View site
              </a>
            )}
          </div>
        </div>

        <p className="mt-1 text-[11px] text-white/70">
          Browse every design, preview it on your own pages, then apply it. Your text and photos stay exactly as they are.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white shadow" style={{ backgroundColor: hex }} />
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Current design</div>
            <div className="text-xs sm:text-sm font-black text-slate-900 truncate">
              {loading ? <SkeletonLine w="w-32" h="h-4" className="mt-1" /> : label}
            </div>
          </div>
        </div>
        <span className="text-[11px] text-slate-500">
          Your business category: <strong className="text-slate-800">{site?.category || school?.business_category || 'school'}</strong>
        </span>
      </div>

      {loading ? (
        <SkeletonCards count={6} />
      ) : (
        <WebsiteThemeGallery
          onSelected={(id) => setSite((prev) => (prev ? { ...prev, theme_color: id } : prev))}
        />
      )}
    </div>
  );
}
