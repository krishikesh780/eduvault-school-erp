import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch, clearSession, getRefreshToken, getToken, logoutSession, setRefreshToken, setToken } from '../api/client';

const AuthContext = createContext(null);
const TOKEN_KEY = 'eduvault_token';

export function AuthProvider({ children }) {
  const [school, setSchool] = useState(null);
  const [loading, setLoading] = useState(true);
  const schoolRef = useRef(null);
  schoolRef.current = school;

  // Validate whatever token this browser already holds. Runs on first mount and
  // whenever another tab changes the session, so every tab agrees on the state.
  const hydrateSession = useCallback(async () => {
    const tok = getToken();
    if (!tok) {
      setSchool(null);
      return null;
    }
    try {
      const me = await apiFetch('/auth/me');
      setSchool(me);
      try {
        if (me?.website_slug) localStorage.setItem('eduvault_site_slug', me.website_slug);
      } catch {}
      return me;
    } catch (err) {
      // Only a real auth failure ends the session; a network blip must not
      // silently sign the user out.
      if (err?.status === 401 || err?.status === 403) {
        clearSession();
        setSchool(null);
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
    const onExpired = () => setSchool(null);
    // Login/logout in one tab must update every other open tab.
    const onStorage = (e) => {
      if (e.key !== null && e.key !== TOKEN_KEY) return;
      if (!getToken()) {
        setSchool(null);
        return;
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
