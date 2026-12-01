import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, clearSession, getRefreshToken, getToken, logoutSession, setRefreshToken, setToken } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [school, setSchool] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const tok = getToken();
    if (!tok) {
      setLoading(false);
      return;
    }
    apiFetch('/auth/me')
      .then((me) => setSchool(me))
      .catch(() => {
        clearSession();
        setSchool(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onExpired = () => setSchool(null);
    window.addEventListener('eduvault:session-expired', onExpired);
    return () => window.removeEventListener('eduvault:session-expired', onExpired);
  }, []);

  function persistSession(data) {
    setToken(data.access_token);
    setRefreshToken(data.refresh_token || '');
    setSchool(data.school);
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
