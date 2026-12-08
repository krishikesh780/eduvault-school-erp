import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchMyFeatures, readCachedFeatures } from '../lib/featureAccess';
import { PageSkeleton } from './ui/Loading';

/**
 * Client-side module gate. Hides a disabled module route for the school;
 * the backend enforces the same rule independently.
 */
export default function FeatureGuard({ moduleKey, children }) {
  const { school } = useAuth();
  const [allowed, setAllowed] = useState(() => {
    const cached = readCachedFeatures(school?.id);
    return cached ? cached.some((m) => m.module_key === moduleKey) : null;
  });

  useEffect(() => {
    let alive = true;
    if (!school?.id) {
      setAllowed(true); // super admin console — no client module gate
      return undefined;
    }
    const cached = readCachedFeatures(school.id);
    if (cached) setAllowed(cached.some((m) => m.module_key === moduleKey));
    fetchMyFeatures(true, school.id).then((mods) => {
      if (!alive) return;
      if (mods) setAllowed(mods.some((m) => m.module_key === moduleKey));
      else setAllowed((prev) => (prev === null ? true : prev));
    });
    return () => {
      alive = false;
    };
  }, [moduleKey, school?.id]);

  if (allowed === null) {
    return <PageSkeleton variant="panel" />;
  }
  if (!allowed) return <Navigate to="/dashboard" replace />;
  return children;
}
