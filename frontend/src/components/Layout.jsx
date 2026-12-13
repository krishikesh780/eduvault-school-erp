import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Blocks,
  Building2,
  ExternalLink,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Palette,
  ReceiptIndianRupee,
  ReceiptText,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCog,
  Workflow,
  X,
  RefreshCw,
} from 'lucide-react';
import { fetchMyFeatures, readCachedFeatures } from '../lib/featureAccess';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import usePermission from '../hooks/usePermission';
import PreviewBanner from './preview/PreviewBanner';
import {
  applyDashboardTheme,
  getCachedPlatformTheme,
  resetDashboardTheme,
  syncPlatformTheme,
} from '../lib/brandTheme';
import { resolveFeatureIcon } from '../lib/featureIcons';
import { byKey, useCatalog } from '../lib/catalog';
import { dashboardCopy } from '../lib/dashboardCopy';
import { canPreviewOwnSite, ownPreviewUrl } from '../lib/sitePreview';
import { useBrandName } from '../lib/brandName';
import OnboardingTour from './OnboardingTour';
import UpgradeDialog from './UpgradeDialog';
import { BrandMark } from './BrandLogo';

// ── Client sidebar contract ───────────────────────────────────────────────
// The sidebar is driven by the Super Admin module registry (/features/my):
// label, group and sort_order all come from that row, so an edit in
// `/admin/features` is the source of truth for every tenant. A business
// category may still supply its own wording (catalog `module_labels` /
// `module_groups`), but only for modules the Super Admin has not customised.
const OVERVIEW_FALLBACK = {
  to: '/dashboard',
  label: 'Overview',
  icon: LayoutDashboard,
  perm: null,
  tour: 'nav-overview',
  group: '',
  sortOrder: 0,
};

function navRank(item) {
  return Number.isFinite(item.sortOrder) ? item.sortOrder : 1000;
}

export default function Layout({ children }) {
  const { school, logout, preview } = useAuth();
  const brandName = useBrandName();
  const { items: catalogItems } = useCatalog();
  const navigate = useNavigate();
  const isAdmin = school?.role === 'super_admin';
  // Self-registered schools waiting for approval — badge on the Clients nav.
  const [pendingCount, setPendingCount] = useState(0);
  // New (unread) admission enquiries — badge on the Inquiries nav item.
  const [newInquiries, setNewInquiries] = useState(0);
  // Client website-design requests waiting on the team — badge on the queue nav.
  const [designRequests, setDesignRequests] = useState(0);

  const [platformTheme, setPlatformTheme] = useState(() => getCachedPlatformTheme());
  const [navOpen, setNavOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  // Free tenants get an upgrade prompt in the sidebar footer; paid tiers do not.
  const isFreePlan = !isAdmin && (school?.plan_code || '') === 'free';

  // Freeze the page behind the mobile drawer so the backdrop cannot scroll.
  useEffect(() => {
    document.body.style.overflow = navOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [navOpen]);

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
    const sync = (attempt = 0) => {
      apiFetch('/features/admin/pending-schools')
        .then((res) => {
          if (alive) setPendingCount(Number(res?.count) || 0);
        })
        .catch(() => {
          // A silent miss left the badge stale; retry twice before giving up.
          if (alive && attempt < 2) setTimeout(() => sync(attempt + 1), 1500 * (attempt + 1));
        });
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
      apiFetch('/website/inquiries?page_size=5')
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

  // School's own public website: powers the "View Your Site" shortcut and the
  // Draft / Live chip on the single "My Website" door.
  const [siteUrl, setSiteUrl] = useState('');
  const [siteStatus, setSiteStatus] = useState('');
  useEffect(() => {
    if (!school?.id || isAdmin) {
      setSiteUrl('');
      setSiteStatus('');
      return undefined;
    }
    let alive = true;
    Promise.all([apiFetch('/website/me'), apiFetch('/website/me/preview').catch(() => null)])
      .then(([w, auth]) => {
        if (!alive) return;
        // Draft sites 404 on the public route, so link with the owner token.
        const mine = { ...(w || {}), exists: auth?.exists ?? w?.exists, slug: auth?.slug || w?.slug, is_published: auth?.is_published ?? w?.is_published };
        if (canPreviewOwnSite(mine, auth)) {
          setSiteUrl(ownPreviewUrl({ site: mine, owner: auth, own: true }) || '');
        }
        if (!w?.exists) setSiteStatus('Draft');
        else if (w?.is_published) setSiteStatus('Live');
        else if (['requested', 'in_progress'].includes(w?.request_status)) setSiteStatus('In review');
        else setSiteStatus('Draft');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [school?.id, isAdmin]);

  const isOwner = school?.account_type !== 'team' && school?.account_type !== 'staff';
  // Nav gating follows permission *codes* (`/auth/me.permission_codes`). The
  // server re-checks the same code on every endpoint, so hiding is cosmetic.
  const { can } = usePermission();
  const canSee = (item) => {
    if (isOwner) return true;
    if (item.code) return can(item.code);
    return true;
  };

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
  const fallbackSchoolNav = [OVERVIEW_FALLBACK];

  // Registry row (label/group/sort_order) is the authority. `label_custom` /
  // `group_custom` tell us the Super Admin renamed it; until then a business
  // category may supply its own wording from the catalog.
  const catRow = byKey(catalogItems, school?.business_category || school?.category || 'school');
  const catLabels = catRow?.module_labels || {};
  const catGroups = catRow?.module_groups || {};
  // Tenant shell name follows the vertical — "School Workspace" only for schools.
  const { workspace: workspaceName, entity: tenantEntity } = dashboardCopy(
    school?.business_category || school?.category || 'school',
  );
  const portalName = `${tenantEntity} Portal`;

  // Stock Sync is a second door onto the `inventory` module (Marg/Vyapar
  // closing-stock reconcile), not a module of its own — so it appears only
  // while inventory is enabled and never needs a new entitlement row.
  const inventoryModule = (featureModules || []).find((m) => m.module_key === 'inventory');
  const syncNavItem = inventoryModule
    ? {
        key: 'pharmacy_sync',
        sortOrder: Number(inventoryModule.sort_order || 0) + 0.5,
        to: '/pharmacy/sync',
        label: (!inventoryModule.group_custom && catLabels.pharmacy_sync) || 'Stock Sync',
        icon: RefreshCw,
        perm: inventoryModule.permission || null,
        code: 'inventory.read',
        tour: 'nav-pharmacy-sync',
        group:
          (!inventoryModule.group_custom && catGroups[inventoryModule.module_key]) ||
          inventoryModule.group_label ||
          '',
      }
    : null;

  const schoolNav = (
    !isAdmin && !navReady
      ? []
      : [
          ...(featureModules
            ? featureModules.flatMap((m) => {
                const group =
                  (!m.group_custom && catGroups[m.module_key]) || m.group_label;
                const label =
                  (!m.label_custom && catLabels[m.module_key]) || m.label;
                // ONE door for the website. The AI builder, the design gallery and
                // the per-page editor are steps INSIDE "My Website" — never separate
                // menu items, so a first-time client has exactly one place to go.
                if (m.module_key === 'website') {
                  return [
                    {
                      key: 'website',
                      sortOrder: m.sort_order,
                      to: m.path || '/website-setup',
                      // Super Admin can rename the module; until then the client sees
                      // a plain "My Website", never "AI Website Builder" jargon.
                      label: m.label_custom ? label : 'My Website',
                      icon: resolveFeatureIcon(m.icon),
                      perm: m.permission || null,
                      code: m.permission_code || null,
                      tour: 'nav-website',
                      group,
                      status: siteStatus,
                    },
                  ];
                }
                return [
                  {
                    key: m.module_key,
                    sortOrder: m.sort_order,
                    to: m.path || `/module/${m.module_key}`,
                    label,
                    icon: resolveFeatureIcon(m.icon),
                    perm: m.permission || null,
                    code: m.permission_code || null,
                    tour: `nav-${m.module_key}`,
                    group,
                  },
                ];
              })
            : fallbackSchoolNav),
          ...(syncNavItem ? [syncNavItem] : []),
          // Staff is not a feature module: it is an Administration surface gated
          // by the `manage_staff` permission, so the sidebar follows the codes.
          {
            key: 'staff',
            sortOrder: 9990,
            to: '/staff',
            label: 'Staff & Roles',
            icon: UserCog,
            perm: 'manage_staff',
            code: 'staff.read',
            tour: 'nav-staff',
            group: 'Administration',
          },
          // Billing is not a feature module either: "My Orders" is the client's own
          // purchase history, gated by the `billing.read` code (owner-only by default).
          {
            key: 'orders',
            sortOrder: 9985,
            to: '/my-orders',
            label: 'My Orders',
            icon: ReceiptText,
            code: 'billing.read',
            tour: 'nav-orders',
            group: 'Administration',
          },
        ]
  ).filter(canSee);

  // Website module is both a Campus sidebar item and the 1-click top action pill.
  const websiteItem = schoolNav.find((item) => item.key === 'website');
  // Sidebar is driven entirely by the Super Admin module registry, so Notice
  // Board / Inquiries disappear the moment they are disabled for this school.
  const clientNav = schoolNav
    .map((item) => (item.key === 'inquiries' ? { ...item, badge: newInquiries } : item))
    .sort((a, b) => navRank(a) - navRank(b));

  // Super Admin sidebar is a DB registry (`admin_panels`): a new panel is a row,
  // and the server only returns panels this account may see.
  const [adminPanels, setAdminPanels] = useState(null);
  useEffect(() => {
    if (!isAdmin) {
      setAdminPanels(null);
      return undefined;
    }
    let alive = true;
    const sync = () => {
      apiFetch('/admin/panels')
        .then((res) => {
          if (alive && Array.isArray(res?.items)) setAdminPanels(res.items);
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

  // Open design requests (Super Admin only) — the queue badge.
  useEffect(() => {
    if (!isAdmin) {
      setDesignRequests(0);
      return undefined;
    }
    let alive = true;
    const sync = () => {
      apiFetch('/website/admin/requests/summary')
        .then((res) => {
          if (alive) setDesignRequests(Number(res?.open) || 0);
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

  const ADMIN_ICONS = {
    Blocks,
    Monitor,
    Inbox,
    Building2,
    ReceiptIndianRupee,
    Sparkles,
    Palette,
    Workflow,
    ShieldCheck,
    Settings,
    ExternalLink,
  };

  const adminNavFromRegistry = (adminPanels || []).map((p) => ({
    to: p.path,
    label: p.label,
    icon: ADMIN_ICONS[p.icon] || LayoutDashboard,
    key: p.key,
    group: p.group || '',
    external: Boolean(p.external),
    badge:
      p.key === 'clients'
        ? pendingCount
        : p.key === 'website_requests'
          ? designRequests
          : undefined,
    tour: p.key === 'clients' ? 'nav-clients' : undefined,
  }));

  const navItems = isAdmin
    ? adminNavFromRegistry.length
      ? adminNavFromRegistry
      : [
          { to: '/admin/saas-website', label: 'Platform Website', icon: Monitor, group: 'My Platform' },
          { to: '/admin/automation', label: 'Automation & Emails', icon: Workflow, group: 'My Platform' },
          { to: '/admin/security', label: 'Security & Audit', icon: ShieldCheck, group: 'My Platform' },
          { to: '/admin/settings', label: 'Team & Settings', icon: Settings, group: 'My Platform' },
          { to: '/admin/clients', label: 'Client Control', icon: Building2, tour: 'nav-clients', badge: pendingCount, group: 'Client Operations' },
          { to: '/admin/billing', label: 'Billing & Subscriptions', icon: ReceiptIndianRupee, group: 'Client Operations' },
          { to: '/admin/themes', label: 'Themes & Templates', icon: Palette, group: 'Client Operations' },
          { to: '/admin/website-requests', label: 'Website Requests', icon: Inbox, badge: designRequests, group: 'Client Operations' },
          { to: '/admin/plugins', label: 'Plugins & Modules', icon: Blocks, group: 'Client Operations' },
          { to: '/admin/ai-studio', label: 'AI Studio', icon: Sparkles, group: 'Client Operations' },
          { to: '/site', label: 'Live Site', icon: ExternalLink, external: true, group: '' },
        ]
    : clientNav;

  const showAiPill = isAdmin || Boolean(websiteItem) || !featureModules;

  function handleLogout() {
    // Leaving a sandbox preview must return to the console, not sign the
    // platform owner out of their own session.
    if (preview?.token) {
      const key = preview.module_key;
      logout();
      window.location.replace(key ? `/admin/plugins/${key}` : '/admin/plugins');
      return;
    }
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
        className={`w-64 h-[100dvh] max-h-[100dvh] fixed lg:sticky top-0 left-0 z-50 text-slate-100 flex flex-col shrink-0 border-r transition-transform duration-200 ${
          isAdmin
            ? 'bg-[#131E3A] border-white/10'
            : 'bg-slate-950 border-slate-800/80'
        } ${navOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div
          className={`shrink-0 px-4 py-4 border-b flex items-center gap-2.5 ${
            isAdmin ? 'border-white/10' : 'border-slate-800'
          }`}
        >
          <div className="w-9 h-9 rounded-xl overflow-hidden ring-1 ring-white/15 shadow-sm">
            <BrandMark className="w-full h-full" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-tight text-white">{brandName}</div>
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
                  : portalName}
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
          <div className="shrink-0 px-4 py-3 border-b border-slate-800/80 bg-slate-900/50">
            <div className="flex items-center gap-2 text-xs font-semibold text-white truncate">
              <Building2 className="w-4 h-4 text-brand-300 shrink-0" />
              <span className="truncate">{school?.school_name}</span>
            </div>
            {school?.city && (
              <div className="text-[11px] text-slate-400 mt-0.5 truncate">{school.city}</div>
            )}
          </div>
        )}

        <nav className="flex-1 min-h-0 p-3 space-y-1 overflow-y-auto overscroll-contain">
          {!isAdmin && !navReady && (
            <div className="space-y-1.5 px-1 pt-1">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-9 rounded-xl bg-slate-800/60 animate-pulse" />
              ))}
            </div>
          )}
          {navItems.map(({ to, label, icon: Icon, tour, badge, external, status }, idx) => {
            const prevGroup = idx > 0 ? navItems[idx - 1].group : null;
            const showGroup = Boolean(navItems[idx].group) && navItems[idx].group !== prevGroup;
            const itemClass = (isActive) =>
              `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                isActive
                  ? 'bg-brand-600 text-white shadow-sm'
                  : isAdmin
                    ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                    : 'text-slate-300 hover:bg-slate-800/90 hover:text-white'
              }`;
            const inner = (
              <>
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
                {badge > 0 ? (
                  <span className="ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#1D2B4F]">
                    {badge}
                  </span>
                ) : status ? (
                  <span
                    className={`ml-auto rounded-full px-1.5 py-0.5 text-[9px] font-black uppercase leading-none tracking-wide ${
                      status === 'Live'
                        ? 'bg-emerald-400 text-[#08251A]'
                        : status === 'In review'
                          ? 'bg-amber-400 text-[#1D2B4F]'
                          : 'bg-slate-600 text-white'
                    }`}
                  >
                    {status}
                  </span>
                ) : null}
              </>
            );
            return (
              <React.Fragment key={`${to}-${idx}`}>
                {showGroup && (
                  <div
                    className={`px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 ${
                      idx === 0 ? 'pt-1' : 'pt-3'
                    }`}
                  >
                    {navItems[idx].group}
                  </div>
                )}
                {external ? (
                  <a href={to} target="_blank" rel="noreferrer" data-tour={tour || undefined} className={itemClass(false)}>
                    {inner}
                  </a>
                ) : (
                  <NavLink to={to} data-tour={tour || undefined} onClick={() => setNavOpen(false)} className={({ isActive }) => itemClass(isActive)}>
                    {inner}
                  </NavLink>
                )}
              </React.Fragment>
            );
          })}
        </nav>

        <div
          className={`shrink-0 p-3 border-t ${
            isAdmin ? 'border-white/10 bg-[#131E3A]' : 'border-slate-800 bg-slate-950'
          } space-y-1.5`}
        >
          {isFreePlan && (
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-200 text-xs font-semibold hover:bg-emerald-500/25 transition"
            >
              <Sparkles className="w-4 h-4" />
              Free plan · Upgrade
            </button>
          )}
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
              {isAdmin ? 'Platform Console' : workspaceName}
            </div>
            <div className="text-xs font-semibold text-slate-600 truncate">
              {isAdmin ? `${brandName} · Super Admin` : school?.school_name || brandName}
            </div>
          </div>

          {showAiPill && (
          <NavLink
            to={isAdmin ? '/admin/ai-studio' : '/website-setup'}
            data-tour="nav-website"
            title={isAdmin ? 'AI website builder control' : 'Your website: design, photos, pages — then go live'}
            className={({ isActive }) =>
              `group relative inline-flex items-center gap-2 pl-3 pr-3.5 py-2 rounded-full text-[11px] sm:text-xs font-black text-white shadow-md transition-all hover:-translate-y-0.5 shrink-0 ${
                isActive
                  ? 'bg-gradient-to-r from-[#111C3A] to-[#7C2D12] ring-2 ring-amber-300'
                  : 'bg-gradient-to-r from-[#EE6330] via-[#F59E0B] to-[#EE6330]'
              }`
            }
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="whitespace-nowrap">{isAdmin ? 'AI Website Builder' : 'My Website'}</span>
            {isAdmin ? (
              <span className="hidden sm:inline-flex items-center rounded-full bg-white/25 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide">
                1 Click
              </span>
            ) : siteStatus ? (
              <span className="inline-flex items-center rounded-full bg-white/25 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide">
                {siteStatus}
              </span>
            ) : null}
          </NavLink>
          )}
        </div>
        <PreviewBanner preview={preview} />
        {children}
      </main>

      <OnboardingTour schoolId={school?.id} isAdmin={isAdmin} enabled={Boolean(isAdmin)} />
      {isFreePlan && (
        <UpgradeDialog open={upgradeOpen} onClose={() => setUpgradeOpen(false)} defaultPlan="growth" />
      )}
    </div>
  );
}
