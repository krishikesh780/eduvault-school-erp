import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Building2,
  ExternalLink,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Palette,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { fetchMyFeatures, readCachedFeatures } from '../lib/featureAccess';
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

// ── Client sidebar contract (identical for every tenant & every theme) ──────
// One canonical order + group + label so no school's sidebar can drift:
// Campus (Overview → Admissions → Students → Attendance → AI Website Builder)
// · Finance (Fees → Automation) · Communication (Notice Board → Inquiries).
const CLIENT_NAV_ORDER = [
  'overview', 'admissions', 'students', 'attendance', 'website',
  'fees', 'automation', 'notices', 'inquiries',
];

const CLIENT_NAV_GROUPS = {
  overview: 'Campus',
  admissions: 'Campus',
  students: 'Campus',
  attendance: 'Campus',
  website: 'Campus',
  fees: 'Finance',
  automation: 'Finance',
  notices: 'Communication',
  inquiries: 'Communication',
};

const CLIENT_NAV_LABELS = {
  overview: 'Overview',
  admissions: 'Admissions',
  students: 'Students',
  attendance: 'Attendance',
  website: 'AI Website Builder',
  fees: 'Fee Management',
  automation: 'Fee Automation',
  notices: 'Notice Board',
  inquiries: 'Inquiries',
};

function navRank(item) {
  const idx = CLIENT_NAV_ORDER.indexOf(item.key || '');
  return idx === -1 ? 1000 + (item.sortOrder || 100) : idx * 10;
}

export default function Layout({ children }) {
  const { school, logout } = useAuth();
  const navigate = useNavigate();
  const isAdmin = school?.role === 'super_admin';
  // Self-registered schools waiting for approval — badge on the Clients nav.
  const [pendingCount, setPendingCount] = useState(0);
  // New (unread) admission enquiries — badge on the Inquiries nav item.
  const [newInquiries, setNewInquiries] = useState(0);

  const [platformTheme, setPlatformTheme] = useState(() => getCachedPlatformTheme());
  const [navOpen, setNavOpen] = useState(false);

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

  // Pending tenant approvals (Super Admin only).
  useEffect(() => {
    if (!isAdmin) {
      setPendingCount(0);
      return undefined;
    }
    let alive = true;
    const sync = () => {
      apiFetch('/features/admin/pending-schools')
        .then((res) => {
          if (alive) setPendingCount(Number(res?.count) || 0);
        })
        .catch(() => {});
    };
    sync();
    window.addEventListener('focus', sync);
    return () => {
      alive = false;
      window.removeEventListener('focus', sync);
    };
  }, [isAdmin]);

  // New admission enquiries (unread leads) for the Inquiries badge.
  useEffect(() => {
    if (!school?.id || isAdmin) {
      setNewInquiries(0);
      return undefined;
    }
    let alive = true;
    const load = () => {
      apiFetch('/website/inquiries?page_size=1')
        .then((res) => {
          if (alive) setNewInquiries(Number(res?.summary?.new) || 0);
        })
        .catch(() => {});
    };
    load();
    window.addEventListener('focus', load);
    return () => {
      alive = false;
      window.removeEventListener('focus', load);
    };
  }, [school?.id, isAdmin]);

  // School's own public website (sidebar "View Your Site" shortcut).
  const [siteUrl, setSiteUrl] = useState('');
  useEffect(() => {
    if (!school?.id || isAdmin) {
      setSiteUrl('');
      return undefined;
    }
    let alive = true;
    apiFetch('/website/me')
      .then((w) => {
        if (!alive || !w?.exists || !w?.slug) return;
        setSiteUrl(`/school/${w.slug}`);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [school?.id, isAdmin]);

  const isOwner = school?.account_type !== 'team' && school?.account_type !== 'staff';
  const adminPerms = school?.permissions || {};
  const canSee = (perm) => isOwner || Boolean(adminPerms[perm]);

  // Sidebar is driven by the Super Admin Feature Control registry (/features/my).
  const [featureModules, setFeatureModules] = useState(null);
  const [navReady, setNavReady] = useState(false);

  useEffect(() => {
    if (!school?.id || isAdmin) {
      setFeatureModules(null);
      setNavReady(true);
      return undefined;
    }
    let alive = true;
    // Paint the last confirmed module list immediately — never guess.
    const cached = readCachedFeatures(school.id);
    setFeatureModules(cached);
    setNavReady(Boolean(cached));
    const sync = () => {
      fetchMyFeatures(true, school.id).then((mods) => {
        if (!alive) return;
        if (mods) setFeatureModules(mods);
        setNavReady(true);
      });
    };
    sync();
    window.addEventListener('focus', sync);
    return () => {
      alive = false;
      window.removeEventListener('focus', sync);
    };
  }, [school?.id, isAdmin]);

  // Error-state escape hatch only (features unreachable AND nothing cached).
  const fallbackSchoolNav = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, perm: null, tour: 'nav-overview' },
  ];

  const schoolNav = (
    !isAdmin && !navReady
      ? []
      : featureModules
        ? featureModules.map((m) => ({
            key: m.module_key,
            sortOrder: m.sort_order,
            to: m.path || `/module/${m.module_key}`,
            label: CLIENT_NAV_LABELS[m.module_key] || m.label,
            icon: resolveFeatureIcon(m.icon),
            perm: m.permission || null,
            tour: `nav-${m.module_key}`,
            group: CLIENT_NAV_GROUPS[m.module_key] || m.group_label,
          }))
        : fallbackSchoolNav
  ).filter((item) => isOwner || !item.perm || canSee(item.perm));

  // Website module is both a Campus sidebar item and the 1-click top action pill.
  const websiteItem = schoolNav.find((item) => item.key === 'website');
  // Sidebar is driven entirely by the Super Admin module registry, so Notice
  // Board / Inquiries disappear the moment they are disabled for this school.
  const clientNav = schoolNav
    .map((item) => (item.key === 'inquiries' ? { ...item, badge: newInquiries } : item))
    .sort((a, b) => navRank(a) - navRank(b));

  const navItems = isAdmin
    ? [
        ...(canSee('manage_saas_website') ? [{ to: '/admin/saas-website', label: 'My Website', icon: Monitor }] : []),
        ...(canSee('manage_schools') ? [{ to: '/admin/clients', label: 'Clients', icon: Building2, tour: 'nav-clients', badge: pendingCount }] : []),
        ...(canSee('manage_schools') ? [{ to: '/admin/ai-studio', label: 'AI Studio', icon: Sparkles }] : []),
        ...(canSee('manage_schools') ? [{ to: '/admin/themes', label: 'Website Themes', icon: Palette }] : []),
        { to: '/admin/settings', label: 'Team & Settings', icon: Settings },
      ]
    : clientNav;

  const showAiPill = isAdmin || Boolean(websiteItem) || !featureModules;

  function handleLogout() {
    logout();
    // One common login page for every client and the platform team.
    navigate('/login', { replace: true });
  }

  return (
    <div className={`min-h-screen flex ${isAdmin ? 'bg-[#FFFDF9] text-[#1D2B4F]' : 'bg-slate-50'}`}>
      {navOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setNavOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        className={`w-64 h-screen fixed lg:sticky top-0 left-0 z-50 text-slate-100 flex flex-col shrink-0 border-r transition-transform duration-200 ${
          isAdmin
            ? 'bg-[#131E3A] border-white/10'
            : 'bg-slate-950 border-slate-800/80'
        } ${navOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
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
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setNavOpen(false)}
            className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 lg:hidden"
          >
            <X className="w-4 h-4" />
          </button>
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
          {!isAdmin && !navReady && (
            <div className="space-y-1.5 px-1 pt-1">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-9 rounded-xl bg-slate-800/60 animate-pulse" />
              ))}
            </div>
          )}
          {navItems.map(({ to, label, icon: Icon, tour, badge }, idx) => {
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
                  onClick={() => setNavOpen(false)}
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
                  {badge > 0 && (
                    <span className="ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#1D2B4F]">
                      {badge}
                    </span>
                  )}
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
          {siteUrl && (
            <a
              href={siteUrl}
              target="_blank"
              rel="noreferrer"
              className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                isAdmin
                  ? 'bg-white/5 text-[#FBBF24] hover:bg-white/10'
                  : 'bg-white/5 text-brand-200 hover:bg-white/10'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              View Your Site
            </a>
          )}
          {isAdmin && (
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
          )}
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

      <main className="flex-1 min-w-0 overflow-x-clip">
        <div
          className={`sticky top-0 z-30 h-14 px-4 flex items-center justify-between gap-3 border-b backdrop-blur ${
            isAdmin
              ? 'bg-[#FFFDF9]/90 border-[#EE6330]/15'
              : 'bg-white/90 border-slate-200'
          }`}
        >
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setNavOpen(true)}
            className="lg:hidden -ml-1 p-2 rounded-lg text-slate-600 hover:bg-slate-100 shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 truncate">
              {isAdmin ? 'Platform Console' : 'School Workspace'}
            </div>
            <div className="text-xs font-semibold text-slate-600 truncate">
              {isAdmin ? 'EduVault · Super Admin' : school?.school_name || 'EduVault'}
            </div>
          </div>

          {showAiPill && (
          <NavLink
            to={isAdmin ? '/admin/ai-studio' : '/ai-website-builder'}
            data-tour="nav-website"
            title={isAdmin ? 'AI website builder control' : 'Pick a theme, build your school website in 1 click'}
            className={({ isActive }) =>
              `group relative inline-flex items-center gap-2 pl-3 pr-3.5 py-2 rounded-full text-[11px] sm:text-xs font-black text-white shadow-md transition-all hover:-translate-y-0.5 shrink-0 ${
                isActive
                  ? 'bg-gradient-to-r from-[#111C3A] to-[#7C2D12] ring-2 ring-amber-300'
                  : 'bg-gradient-to-r from-[#EE6330] via-[#F59E0B] to-[#EE6330]'
              }`
            }
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="whitespace-nowrap">AI Website Builder</span>
            <span className="hidden sm:inline-flex items-center rounded-full bg-white/25 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide">
              1 Click
            </span>
          </NavLink>
          )}
        </div>
        {children}
      </main>

      <OnboardingTour schoolId={school?.id} isAdmin={isAdmin} enabled={Boolean(isAdmin)} />
    </div>
  );
}
