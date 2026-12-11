import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import FeatureGuard from './components/FeatureGuard';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import DashboardPage from './pages/DashboardPage';
import AdmissionsPage from './pages/AdmissionsPage';
import StudentsPage from './pages/StudentsPage';
import NoticesPage from './pages/NoticesPage';
import InquiriesPage from './pages/InquiriesPage';
import AttendancePage from './pages/AttendancePage';
import FeesPage from './pages/FeesPage';
import AutomationPage from './pages/AutomationPage';
import AiWebsiteBuilderPage from './pages/AiWebsiteBuilderPage';
import PreviewPage from './pages/PreviewPage';
import AdminSaasSitePage from './pages/AdminSaasSitePage';
import AdminSettingsPage from './pages/AdminSettingsPage';
import AdminSecurityPage from './pages/AdminSecurityPage';
import AdminAiStudioPage from './pages/AdminAiStudioPage';
import AdminAutomationPage from './pages/AdminAutomationPage';
import AdminBillingPage from './pages/AdminBillingPage';
import AdminWebsiteThemesPage from './pages/AdminWebsiteThemesPage';
import AdminWebsiteRequestsPage from './pages/AdminWebsiteRequestsPage';
import AdminPluginsPage from './pages/AdminPluginsPage';
import AdminPluginDetailPage from './pages/AdminPluginDetailPage';
import PluginPreviewStartPage from './pages/PluginPreviewStartPage';
import AdminClientsPage from './pages/AdminClientsPage';
import AdminClientSiteEditorPage from './pages/AdminClientSiteEditorPage';
import ClientSiteEditorPage from './pages/ClientSiteEditorPage';
import ClientThemesPage from './pages/ClientThemesPage';
import StaffPage from './pages/StaffPage';
import MyOrdersPage from './pages/MyOrdersPage';
import FeatureModulePage from './pages/FeatureModulePage';
import PublicSchoolWebsitePage from './pages/PublicSchoolWebsitePage';
import PublicPharmacyCatalogPage from './pages/PublicPharmacyCatalogPage';
import PublicPharmacyCompliancePage from './pages/PublicPharmacyCompliancePage';
import InventoryPage from './pages/pharmacy/InventoryPage';
import SyncPage from './pages/pharmacy/SyncPage';
import PurchasesPage from './pages/pharmacy/PurchasesPage';
import ImportReviewPage from './pages/pharmacy/ImportReviewPage';
import SalesPage from './pages/pharmacy/SalesPage';
import CatalogPage from './pages/pharmacy/CatalogPage';
import CompliancePage from './pages/pharmacy/CompliancePage';
import ThemePreviewPage from './pages/ThemePreviewPage';
import PendingApprovalPage from './pages/PendingApprovalPage';
import { tenantSlug, appLoginUrl, isCustomHost, resolveCustomHost } from './lib/tenantHost';
import { homePathFor } from './lib/homePath';
import { isPublicPrefix } from './lib/siteRoutes';
import { useBrandName } from './lib/brandName';
import { LoadingNote, PageSkeleton } from './components/ui/Loading';

function AppLoading() {
  const brandName = useBrandName();
  // The real product name under the mark beats a grey bar: the shell has nothing
  // else to identify it while the session resolves.
  return <PageSkeleton variant="splash" label={brandName} />;
}

function TenantLoginRedirect() {
  useEffect(() => {
    window.location.replace(appLoginUrl());
  }, []);
  return (
    <div className="min-h-screen flex items-center justify-center text-sm text-neutral-500">
      <LoadingNote>Redirecting to login…</LoadingNote>
    </div>
  );
}

/**
 * Industry-namespaced public sites: `/tax/kumar-tax`, `/gym/iron-house`,
 * `/digital-marketing/adreach`. Any 2–3 segment URL reaches this last route, so
 * the prefix is validated against the category catalog; anything else falls home.
 */
function PublicSiteRoute({ children }) {
  const { sitePrefix } = useParams();
  if (!isPublicPrefix(sitePrefix)) return <Navigate to="/" replace />;
  return children;
}

function Protected({ children }) {
  const { school, loading } = useAuth();
  if (loading) {
    return <AppLoading />;
  }
  if (!school) return <Navigate to="/login" replace />;
  // Self-registered tenants stay locked out of every module until a platform
  // admin approves them — the backend enforces this independently.
  const isPlatform = school.role === 'super_admin';
  const status = (school.status || 'active').toLowerCase();
  if (!isPlatform && status !== 'active') {
    return <PendingApprovalPage />;
  }
  return <Layout>{children}</Layout>;
}

// A signed-in visitor should never see the marketing page or the login form
// again: both send them straight to their dashboard.
function HomeRoute() {
  const { school, loading } = useAuth();
  if (loading) {
    return <AppLoading />;
  }
  if (school) return <Navigate to={homePathFor(school)} replace />;
  return <LandingPage />;
}

function GuestOnly({ children }) {
  const { school, loading } = useAuth();
  if (loading) {
    return <PageSkeleton variant="splash" />;
  }
  if (school) return <Navigate to={homePathFor(school)} replace />;
  return children;
}

export default function App() {
  // Client subdomain hosting: gd-school.selectionaim.com renders that school's
  // live website for every path (no admin/login routes are exposed there).
  const tenant = tenantSlug();

  // Client *custom* domain hosting: livicafe.in (any host that is not ours) is
  // resolved server-side to a school slug, then rendered like a tenant subdomain.
  const [customTenant, setCustomTenant] = useState('');
  useEffect(() => {
    if (tenant || !isCustomHost()) return;
    let alive = true;
    resolveCustomHost()
      .then((slug) => {
        if (alive && slug) setCustomTenant(slug);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tenant]);

  const hostedTenant = tenant || customTenant;

  if (hostedTenant) {
    return (
      <AuthProvider>
        <Toaster position="top-right" richColors />
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<TenantLoginRedirect />} />
            <Route path="/school/:slug/login" element={<TenantLoginRedirect />} />
            <Route path="/school/:slug" element={<PublicSchoolWebsitePage />} />
            <Route path="/school/:slug/:section" element={<PublicSchoolWebsitePage />} />
            <Route path="*" element={<PublicSchoolWebsitePage slugOverride={hostedTenant} />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    );
  }

  return (
    <AuthProvider>
      <Toaster position="top-right" richColors />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomeRoute />} />
          {/* Public preview of the main SaaS website — reachable even when signed in. */}
          <Route path="/site" element={<LandingPage />} />
          <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="/school/:slug/login" element={<Navigate to="/login" replace />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/__/auth/action" element={<ResetPasswordPage />} />
          <Route path="/dashboard" element={<Protected><DashboardPage /></Protected>} />
          <Route path="/admissions" element={<Protected><FeatureGuard moduleKey="admissions"><AdmissionsPage /></FeatureGuard></Protected>} />
          <Route path="/students" element={<Protected><FeatureGuard moduleKey="students"><StudentsPage /></FeatureGuard></Protected>} />
          <Route path="/notices" element={<Protected><FeatureGuard moduleKey="notices"><NoticesPage /></FeatureGuard></Protected>} />
          <Route path="/inquiries" element={<Protected><FeatureGuard moduleKey="inquiries"><InquiriesPage /></FeatureGuard></Protected>} />
          <Route path="/attendance" element={<Protected><FeatureGuard moduleKey="attendance"><AttendancePage /></FeatureGuard></Protected>} />
          <Route path="/staff" element={<Protected><StaffPage /></Protected>} />
          <Route path="/my-orders" element={<Protected><MyOrdersPage /></Protected>} />
          <Route path="/fees" element={<Protected><FeatureGuard moduleKey="fees"><FeesPage /></FeatureGuard></Protected>} />
          <Route path="/automation" element={<Protected><FeatureGuard moduleKey="automation"><AutomationPage /></FeatureGuard></Protected>} />
          <Route path="/website-setup" element={<Protected><FeatureGuard moduleKey="website"><AiWebsiteBuilderPage defaultTab="manage" /></FeatureGuard></Protected>} />
          <Route path="/website/edit" element={<ClientSiteEditorPage />} />
          <Route path="/website-themes" element={<Protected><FeatureGuard moduleKey="website"><ClientThemesPage /></FeatureGuard></Protected>} />
          <Route path="/ai-website-builder" element={<Navigate to="/website-setup?tab=ai" replace />} />
          <Route path="/ai-website-builder/preview" element={<Protected><FeatureGuard moduleKey="website"><PreviewPage /></FeatureGuard></Protected>} />
          <Route path="/admin/saas-website" element={<Protected><AdminSaasSitePage /></Protected>} />
          <Route path="/admin/clients" element={<Protected><AdminClientsPage /></Protected>} />
          <Route path="/admin/client-site/:schoolId" element={<AdminClientSiteEditorPage />} />
          <Route path="/admin/settings" element={<Protected><AdminSettingsPage /></Protected>} />
          <Route path="/admin/security" element={<Protected><AdminSecurityPage /></Protected>} />
          <Route path="/admin/client-access" element={<Navigate to="/admin/clients" replace />} />
          <Route path="/admin/ai-studio" element={<Protected><AdminAiStudioPage /></Protected>} />
          <Route path="/admin/themes" element={<Protected><AdminWebsiteThemesPage /></Protected>} />
          <Route path="/admin/website-requests" element={<Protected><AdminWebsiteRequestsPage /></Protected>} />
          <Route path="/admin/plugins" element={<Protected><AdminPluginsPage /></Protected>} />
          <Route path="/admin/plugins/:moduleKey" element={<Protected><AdminPluginDetailPage /></Protected>} />
          {/* Deliberately outside <Protected>: the preview bootstrap must not
              mount the admin shell, it opens the real tenant app instead. */}
          <Route path="/preview/start/:moduleKey" element={<PluginPreviewStartPage />} />
          <Route path="/admin/automation" element={<Protected><AdminAutomationPage /></Protected>} />
          <Route path="/admin/billing" element={<Protected><AdminBillingPage /></Protected>} />
          <Route path="/admin/features" element={<Navigate to="/admin/clients" replace />} />
          <Route path="/module/:moduleKey" element={<Protected><FeatureModulePage /></Protected>} />
          <Route path="/pharmacy/inventory" element={<Protected><FeatureGuard moduleKey="inventory"><InventoryPage /></FeatureGuard></Protected>} />
          <Route path="/pharmacy/purchases" element={<Protected><FeatureGuard moduleKey="purchases"><PurchasesPage /></FeatureGuard></Protected>} />
          <Route path="/pharmacy/imports/:jobId" element={<Protected><FeatureGuard moduleKey="purchases"><ImportReviewPage /></FeatureGuard></Protected>} />
          <Route path="/pharmacy/sales" element={<Protected><FeatureGuard moduleKey="sales"><SalesPage /></FeatureGuard></Protected>} />
          <Route path="/pharmacy/catalog" element={<Protected><FeatureGuard moduleKey="catalog"><CatalogPage /></FeatureGuard></Protected>} />
          <Route path="/pharmacy/compliance" element={<Protected><FeatureGuard moduleKey="compliance"><CompliancePage /></FeatureGuard></Protected>} />
          <Route path="/pharmacy/sync" element={<Protected><FeatureGuard moduleKey="inventory"><SyncPage /></FeatureGuard></Protected>} />
          <Route path="/pharmacy/:slug/catalog" element={<PublicPharmacyCatalogPage />} />
          <Route path="/pharmacy/:slug/compliance" element={<PublicPharmacyCompliancePage />} />
          <Route path="/school/:slug" element={<PublicSchoolWebsitePage />} />
          <Route path="/school/:slug/:section" element={<PublicSchoolWebsitePage />} />
          <Route path="/theme-preview/:key" element={<ThemePreviewPage />} />
          <Route path="/theme-preview/:key/:section" element={<ThemePreviewPage />} />
          <Route path="/:sitePrefix/:slug/login" element={<Navigate to="/login" replace />} />
          <Route path="/:sitePrefix/:slug" element={<PublicSiteRoute><PublicSchoolWebsitePage /></PublicSiteRoute>} />
          <Route path="/:sitePrefix/:slug/:section" element={<PublicSiteRoute><PublicSchoolWebsitePage /></PublicSiteRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
