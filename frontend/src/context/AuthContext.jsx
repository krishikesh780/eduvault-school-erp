import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch, clearSession, getRefreshToken, getToken, logoutSession, setRefreshToken, setToken } from '../api/client';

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
  const [school, setSchool] = useState(() => (getToken() ? readCachedMe() : null));
  // A cached user means we already know who is signed in — don't blank the UI
  // (and don't flash "Login") while the session revalidates in the background.
  const [loading, setLoading] = useState(() => !(getToken() && readCachedMe()));
  const schoolRef = useRef(null);
  schoolRef.current = school;

  // Validate whatever token this browser already holds. Runs on first mount and
  // whenever another tab changes the session, so every tab agrees on the state.
  const hydrateSession = useCallback(async () => {
    const tok = getToken();
    if (!tok) {
      setSchool(null);
      writeCachedMe(null);
      return null;
    }
    try {
      const me = await apiFetch('/auth/me');
      setSchool(me);
      writeCachedMe(me);
      try {
        if (me?.website_slug) localStorage.setItem('eduvault_site_slug', me.website_slug);
      } catch {}
      return me;
    } catch (err) {
      // Only a real auth failure ends the session; a network blip or a transient
      // 5xx must not silently sign the user out (that showed "Login" on public
      // pages to an already signed-in Super Admin).
      if (err?.status === 401 || err?.status === 403) {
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
    // Login/logout in one tab must update every other open tab.
    const onStorage = (e) => {
      if (e.key !== null && e.key !== TOKEN_KEY && e.key !== ME_KEY) return;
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
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('eduvault:session-expired', onExpired);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hydrateSession]);

  function persistSession(data) {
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
    setSchool(null);
    writeCachedMe(null);
    logoutSession();
    // Other tabs notice the cleared token through the storage event.
  }

  const permissions = school?.permissions || {};
  const permissionCodes = school?.permission_codes || [];

  function hasPermission(code) {
    if (Array.isArray(code)) return code.some((c) => permissionCodes.includes(c));
    return permissionCodes.includes(code);
  }

  return (
    <AuthContext.Provider
      value={{
        school,
        loading,
        login,
        register,
        logout,
        forgotPassword,
        permissions,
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
