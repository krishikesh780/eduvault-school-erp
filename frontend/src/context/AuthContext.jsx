import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  apiFetch,
  clearSession,
  getRefreshToken,
  getToken,
  logoutSession,
  setRefreshToken,
  setToken,
} from '../api/client';
import { clearPreview, isPreviewActive, readPreview } from '../lib/previewSession';

const AuthContext = createContext(null);
const TOKEN_KEY = 'eduvault_token';
// Last-known `/auth/me` payload. Lets every public page paint the real session
// (Dashboard instead of Login) immediately, without waiting for the API.
const ME_KEY = 'eduvault_me';

function readCachedMe() {
  try {
    const raw = localStorage.getItem(ME_KEY);
    const me = raw ? JSON.parse(raw) : null;
    return me && typeof me === 'object' && me.email ? me : null;
  } catch {
    return null;
  }
}

function writeCachedMe(me) {
  try {
    if (me && me.email) localStorage.setItem(ME_KEY, JSON.stringify(me));
    else localStorage.removeItem(ME_KEY);
  } catch {
    /* storage unavailable — nothing to persist */
  }
}

export function AuthProvider({ children }) {
  const [school, setSchool] = useState(() => (getToken() && !isPreviewActive() ? readCachedMe() : null));
  // A cached user means we already know who is signed in — don't blank the UI
  // (and don't flash "Login") while the session revalidates in the background.
  // A preview tab has no cache of its own, so it always resolves from /auth/me.
  const [loading, setLoading] = useState(() => !(getToken() && readCachedMe() && !isPreviewActive()));
  // A preview tab is signed in as a sandbox tenant; the real admin session sits
  // untouched in localStorage and must not be cached-over or cleared here.
  const [preview, setPreview] = useState(() => readPreview());
  const schoolRef = useRef(null);
  schoolRef.current = school;

  // Validate whatever token this browser already holds. Runs on first mount and
  // whenever another tab changes the session, so every tab agrees on the state.
  const hydrateSession = useCallback(async () => {
    const inPreview = isPreviewActive();
    const tok = getToken();
    if (!tok) {
      setPreview(null);
      setSchool(null);
      if (!inPreview) writeCachedMe(null);
      return null;
    }
    try {
      const me = await apiFetch('/auth/me');
      setSchool(me);
      setPreview(inPreview ? readPreview() : null);
      // Never cache a sandbox identity as "the user of this browser": the next
      // tab would paint a QA tenant before the admin session revalidates.
      if (!inPreview) writeCachedMe(me);
      try {
        if (me?.website_slug) localStorage.setItem('eduvault_site_slug', me.website_slug);
      } catch {}
      return me;
    } catch (err) {
      // Only a real auth failure ends the session; a network blip or a transient
      // 5xx must not silently sign the user out (that showed "Login" on public
      // pages to an already signed-in Super Admin).
      if (err?.status === 401 || err?.status === 403) {
        if (inPreview) {
          // Drop the sandbox session only; the admin stays signed in.
          clearPreview();
          setPreview(null);
          setSchool(null);
          return null;
        }
        clearSession();
        writeCachedMe(null);
        setSchool(null);
        return null;
      }
      if (!schoolRef.current) {
        // Keep trusting the cached user we already painted from.
        const cached = readCachedMe();
        if (cached) setSchool(cached);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    hydrateSession().finally(() => {
      if (alive) setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [hydrateSession]);

  useEffect(() => {
    const onExpired = () => {
      setSchool(null);
      writeCachedMe(null);
    };
    // Preview tab: the sandbox token expired — never touch the admin session.
    const onPreviewExpired = () => {
      setPreview(null);
      setSchool(null);
    };
    // Login/logout in one tab must update every other open tab.
    const onStorage = (e) => {
      if (e.key !== null && e.key !== TOKEN_KEY && e.key !== ME_KEY) return;
      // A preview tab follows its own sandbox session; another tab signing in or
      // out of the platform console must not swap the tenant under it.
      if (isPreviewActive()) return;
      if (!getToken()) {
        setSchool(null);
        writeCachedMe(null);
        return;
      }
      if (e.key === ME_KEY) {
        const cached = readCachedMe();
        if (cached) setSchool(cached);
      }
      hydrateSession();
    };
    // Coming back to a tab after a long pause: re-check the session.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (!getToken()) {
        setSchool(null);
        return;
      }
      if (!schoolRef.current) hydrateSession();
    };

    window.addEventListener('eduvault:session-expired', onExpired);
    window.addEventListener('eduvault:preview-expired', onPreviewExpired);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('eduvault:session-expired', onExpired);
      window.removeEventListener('eduvault:preview-expired', onPreviewExpired);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hydrateSession]);

  function persistSession(data) {
    // A real sign-in always ends any sandbox preview in this tab.
    clearPreview();
    setPreview(null);
    setToken(data.access_token);
    setRefreshToken(data.refresh_token || '');
    setSchool(data.school);
    writeCachedMe(data.school);
    try {
      if (data.school?.website_slug) {
        localStorage.setItem('eduvault_site_slug', data.school.website_slug);
      }
    } catch {}
    return data.school;
  }

  async function login(email, password) {
    const data = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    return persistSession(data);
  }

  async function register(payload) {
    const data = await apiFetch('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return persistSession(data);
  }

  async function forgotPassword(email) {
    return apiFetch('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  function logout() {
    if (isPreviewActive()) {
      // Exiting the sandbox must not sign the platform owner out.
      clearPreview();
      setPreview(null);
      setSchool(null);
      return;
    }
    setSchool(null);
    writeCachedMe(null);
    logoutSession();
    // Other tabs notice the cleared token through the storage event.
  }

  const permissionCodes = school?.permission_codes || [];
  const isOwnerAccount =
    Boolean(school) &&
    (school.role === 'super_admin' ||
      (school.account_type !== 'team' && school.account_type !== 'staff'));

  // Codes only. The old `permissions` boolean map is gone from `/auth/me`; a
  // cached payload from an older build simply yields an empty code list.
  function hasPermission(code) {
    if (!code) return true;
    if (isOwnerAccount) return true;
    const wanted = Array.isArray(code) ? code : [code];
    return wanted.some((c) => permissionCodes.includes(c));
  }

  return (
    <AuthContext.Provider
      value={{
        school,
        loading,
        preview,
        login,
        register,
        logout,
        forgotPassword,
        permissionCodes,
        hasPermission,
        refreshSession: hydrateSession,
        hasRefreshToken: Boolean(getRefreshToken()),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
