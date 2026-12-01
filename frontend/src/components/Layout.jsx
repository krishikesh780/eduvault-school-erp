import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  BellRing,
  Building2,
  ClipboardList,
  ExternalLink,
  Globe,
  GraduationCap,
  HelpCircle,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Monitor,
  Settings,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  applyDashboardTheme,
  getCachedPlatformTheme,
  resetDashboardTheme,
  syncPlatformTheme,
} from '../lib/brandTheme';
import { resolveFeatureIcon } from '../lib/featureIcons';
import OnboardingTour from './OnboardingTour';

export default function Layout({ children }) {
  const { school, logout } = useAuth();
  const navigate = useNavigate();
  const isAdmin = school?.role === 'super_admin';

  const [platformTheme, setPlatformTheme] = useState(() => getCachedPlatformTheme());

  // Apply the platform theme instantly (no flash), then verify against the CMS setting.
  useEffect(() => {
    if (!school?.id) {
      resetDashboardTheme();
      return;
    }
    applyDashboardTheme(platformTheme);
  }, [school?.id, platformTheme]);

  // Exact same theme for Super Admin + every client dashboard (Try Demo included).
  useEffect(() => {
    if (!school?.id) return undefined;
    let alive = true;
    const sync = () => {
      syncPlatformTheme().then((hex) => {
        if (alive && hex) setPlatformTheme(hex);
      });
    };
    sync();
    window.addEventListener('focus', sync);
    return () => {
      alive = false;
      window.removeEventListener('focus', sync);
      resetDashboardTheme();
    };
  }, [school?.id]);

  const isOwner = school?.account_type !== 'team' && school?.account_type !== 'staff';
  const adminPerms = school?.permissions || {};
  const canSee = (perm) => isOwner || Boolean(adminPerms[perm]);

  // Sidebar is driven by the Super Admin Feature Control registry (/features/my).
  const [featureModules, setFeatureModules] = useState(null);

  useEffect(() => {
    if (!school?.id || isAdmin) {
      setFeatureModules(null);
      return undefined;
    }
    let alive = true;
    apiFetch('/features/my')
      .then((res) => {
        if (alive) setFeatureModules(Array.isArray(res?.modules) ? res.modules : []);
      })
      .catch(() => {
        if (alive) setFeatureModules(null);
      });
    return () => {
      alive = false;
    };
  }, [school?.id, isAdmin]);

  const fallbackSchoolNav = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, perm: null, tour: 'nav-overview' },
    { to: '/admissions', label: 'Admissions', icon: ClipboardList, perm: 'manage_students', tour: 'nav-admissions' },
    { to: '/fees', label: 'Fee Management', icon: IndianRupee, perm: 'manage_fees', tour: 'nav-fees' },
    { to: '/automation', label: 'Fee Automation', icon: BellRing, perm: 'manage_fees', tour: 'nav-automation' },
    { to: '/website-setup', label: 'School Website', icon: Globe, perm: 'manage_website', tour: 'nav-website' },
  ];

  const schoolNav = (featureModules && featureModules.length
    ? featureModules.map((m) => ({
        to: m.path || `/module/${m.module_key}`,
        label: m.label,
        icon: resolveFeatureIcon(m.icon),
        perm: m.permission || null,
        tour: `nav-${m.module_key}`,
        group: m.group_label,
      }))
    : fallbackSchoolNav
  ).filter((item) => isOwner || !item.perm || canSee(item.perm));

  const navItems = isAdmin
    ? [
        ...(canSee('manage_saas_website') ? [{ to: '/admin/saas-website', label: 'My Website', icon: Monitor }] : []),
        ...(canSee('manage_schools') ? [{ to: '/admin/clients', label: 'Clients', icon: Building2, tour: 'nav-clients' }] : []),
        ...(canSee('manage_schools') ? [{ to: '/admin/ai-studio', label: 'AI Studio', icon: Sparkles }] : []),
        { to: '/admin/settings', label: 'Team & Settings', icon: Settings },
      ]
    : [
        ...(isOwner || canSee('manage_website')
          ? [{ to: '/ai-website-builder', label: 'Build Website with AI', icon: Sparkles, tour: 'nav-ai-builder' }]
          : []),
        ...schoolNav,
      ];

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <div className={`min-h-screen flex ${isAdmin ? 'bg-[#FFFDF9] text-[#1D2B4F]' : 'bg-slate-50'}`}>
      <aside
        className={`w-60 h-screen sticky top-0 text-slate-100 flex flex-col shrink-0 border-r ${
          isAdmin
            ? 'bg-[#131E3A] border-white/10'
            : 'w-64 bg-slate-950 border-slate-800/80'
        }`}
      >
        <div
          className={`px-4 py-4 border-b flex items-center gap-2.5 ${
            isAdmin ? 'border-white/10' : 'border-slate-800'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-sm ${
              isAdmin
                ? 'bg-brand-600 ring-1 ring-white/15'
                : 'bg-brand-600 ring-1 ring-white/15'
            }`}
          >
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-tight text-white">EduVault</div>
            <div
              className={`text-[11px] font-semibold ${
                isAdmin ? 'text-brand-300 font-medium' : 'text-brand-300 font-medium'
              }`}
            >
              {isAdmin
                ? school?.account_type === 'team'
                  ? `${(school?.team_role || 'team').toUpperCase()} · TEAM`
                  : 'Super Admin'
                : school?.account_type === 'staff'
                  ? `${(school?.team_role || 'staff').replace(/_/g, ' ').toUpperCase()}`
                  : 'School Portal'}
            </div>
          </div>
        </div>

        {!isAdmin && (
          <div className="px-4 py-3 border-b border-slate-800/80 bg-slate-900/50">
            <div className="flex items-center gap-2 text-xs font-semibold text-white truncate">
              <Building2 className="w-4 h-4 text-brand-300 shrink-0" />
              <span className="truncate">{school?.school_name}</span>
            </div>
            {school?.city && (
              <div className="text-[11px] text-slate-400 mt-0.5 truncate">{school.city}</div>
            )}
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map(({ to, label, icon: Icon, tour }, idx) => {
            const prevGroup = idx > 0 ? navItems[idx - 1].group : null;
            const showGroup = !isAdmin && navItems[idx].group && navItems[idx].group !== prevGroup;
            return (
              <React.Fragment key={`${to}-${idx}`}>
                {showGroup && (
                  <div className="px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {navItems[idx].group}
                  </div>
                )}
                <NavLink
                  to={to}
                  data-tour={tour || undefined}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                      isActive
                        ? 'bg-brand-600 text-white shadow-sm'
                        : isAdmin
                          ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                          : 'text-slate-300 hover:bg-slate-800/90 hover:text-white'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </NavLink>
              </React.Fragment>
            );
          })}

          {isAdmin && (
            <a
              href="/"
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold text-slate-300 hover:bg-white/10 hover:text-[#FBBF24] transition-all"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>Live Site</span>
            </a>
          )}
        </nav>

        <div className={`p-3 border-t ${isAdmin ? 'border-white/10' : 'border-slate-800'} space-y-1.5`}>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('eduvault:start-tour'))}
            className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition ${
              isAdmin
                ? 'bg-white/5 text-[#FBBF24] hover:bg-white/10'
                : 'bg-brand-600/20 text-brand-200 hover:bg-brand-600/30'
            }`}
          >
            <HelpCircle className="w-4 h-4" />
            Quick Tour
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition ${
              isAdmin
                ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-x-hidden">
        <div
          className={`sticky top-0 z-30 h-14 px-4 flex items-center justify-between gap-3 border-b backdrop-blur ${
            isAdmin
              ? 'bg-[#FFFDF9]/90 border-[#EE6330]/15'
              : 'bg-white/90 border-slate-200'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 truncate">
              {isAdmin ? 'Platform Console' : 'School Workspace'}
            </div>
            <div className="text-xs font-semibold text-slate-600 truncate">
              {isAdmin ? 'EduVault · Super Admin' : school?.school_name || 'EduVault'}
            </div>
          </div>

          <NavLink
            to={isAdmin ? '/admin/ai-studio' : '/ai-website-builder'}
            title={isAdmin ? 'AI website builder control' : 'Build your school website with AI in 1 click'}
            className={({ isActive }) =>
              `group relative inline-flex items-center gap-1.5 pl-3 pr-3.5 py-2 rounded-full text-[11px] sm:text-xs font-black text-white shadow-md transition-transform hover:-translate-y-0.5 shrink-0 ${
                isActive
                  ? 'bg-gradient-to-r from-[#111C3A] to-[#7C2D12] ring-2 ring-amber-300'
                  : 'bg-gradient-to-r from-[#EE6330] via-[#F59E0B] to-[#EE6330]'
              }`
            }
          >
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-white/20">
              <Sparkles className="w-3 h-3" />
            </span>
            <span className="whitespace-nowrap">
              <span className="hidden sm:inline">Website Builder by AI · </span>1 Click
            </span>
            <span className="absolute -top-1.5 -right-1 px-1.5 py-0.5 rounded-full bg-[#111C3A] text-[8px] font-black uppercase tracking-wider text-amber-300 ring-1 ring-white/40">
              AI
            </span>
          </NavLink>
        </div>
        {children}
      </main>

      <OnboardingTour schoolId={school?.id} isAdmin={isAdmin} />
    </div>
  );
}
