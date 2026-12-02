import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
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
import AttendancePage from './pages/AttendancePage';
import FeesPage from './pages/FeesPage';
import AutomationPage from './pages/AutomationPage';
import AiWebsiteBuilderPage from './pages/AiWebsiteBuilderPage';
import PreviewPage from './pages/PreviewPage';
import AdminSaasSitePage from './pages/AdminSaasSitePage';
import AdminSettingsPage from './pages/AdminSettingsPage';
import AdminAiStudioPage from './pages/AdminAiStudioPage';
import AdminWebsiteThemesPage from './pages/AdminWebsiteThemesPage';
import AdminClientsPage from './pages/AdminClientsPage';
import AdminWebsitesPage from './pages/AdminWebsitesPage';
import FeatureModulePage from './pages/FeatureModulePage';
import PublicSchoolWebsitePage from './pages/PublicSchoolWebsitePage';
import { tenantSlug, appLoginUrl } from './lib/tenantHost';

function TenantLoginRedirect() {
  useEffect(() => {
    window.location.replace(appLoginUrl());
  }, []);
  return <div className="min-h-screen flex items-center justify-center text-sm text-neutral-500">Redirecting to login…</div>;
}

function Protected({ children }) {
  const { school, loading } = useAuth();
  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading EduVault AI...</div>;
  }
  if (!school) return <Navigate to="/login" replace />;
  return <Layout>{children}</Layout>;
}

export default function App() {
  // Client subdomain hosting: gd-school.selectionm.com renders that school's
  // live website for every path (no admin/login routes are exposed there).
  const tenant = tenantSlug();

  if (tenant) {
    return (
      <AuthProvider>
        <Toaster position="top-right" richColors />
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<TenantLoginRedirect />} />
            <Route path="/school/:slug" element={<PublicSchoolWebsitePage />} />
            <Route path="/school/:slug/:section" element={<PublicSchoolWebsitePage />} />
            <Route path="*" element={<PublicSchoolWebsitePage slugOverride={tenant} />} />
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
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/__/auth/action" element={<ResetPasswordPage />} />
          <Route path="/dashboard" element={<Protected><DashboardPage /></Protected>} />
          <Route path="/admissions" element={<Protected><FeatureGuard moduleKey="admissions"><AdmissionsPage /></FeatureGuard></Protected>} />
          <Route path="/students" element={<Protected><FeatureGuard moduleKey="students"><StudentsPage /></FeatureGuard></Protected>} />
          <Route path="/attendance" element={<Protected><FeatureGuard moduleKey="attendance"><AttendancePage /></FeatureGuard></Protected>} />
          <Route path="/fees" element={<Protected><FeatureGuard moduleKey="fees"><FeesPage /></FeatureGuard></Protected>} />
          <Route path="/automation" element={<Protected><FeatureGuard moduleKey="automation"><AutomationPage /></FeatureGuard></Protected>} />
          <Route path="/website-setup" element={<Protected><FeatureGuard moduleKey="website"><AiWebsiteBuilderPage defaultTab="manage" /></FeatureGuard></Protected>} />
          <Route path="/ai-website-builder" element={<Protected><FeatureGuard moduleKey="website"><AiWebsiteBuilderPage /></FeatureGuard></Protected>} />
          <Route path="/ai-website-builder/preview" element={<Protected><FeatureGuard moduleKey="website"><PreviewPage /></FeatureGuard></Protected>} />
          <Route path="/admin/saas-website" element={<Protected><AdminSaasSitePage /></Protected>} />
          <Route path="/admin/clients" element={<Protected><AdminClientsPage /></Protected>} />
          <Route path="/admin/websites" element={<Protected><AdminWebsitesPage /></Protected>} />
          <Route path="/admin/settings" element={<Protected><AdminSettingsPage /></Protected>} />
          <Route path="/admin/client-access" element={<Navigate to="/admin/clients" replace />} />
          <Route path="/admin/ai-studio" element={<Protected><AdminAiStudioPage /></Protected>} />
          <Route path="/admin/themes" element={<Protected><AdminWebsiteThemesPage /></Protected>} />
          <Route path="/admin/features" element={<Navigate to="/admin/clients?tab=modules" replace />} />
          <Route path="/module/:moduleKey" element={<Protected><FeatureModulePage /></Protected>} />
          <Route path="/school/:slug" element={<PublicSchoolWebsitePage />} />
          <Route path="/school/:slug/:section" element={<PublicSchoolWebsitePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
