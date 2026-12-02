import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchMyFeatures } from '../lib/featureAccess';

/**
 * Client-side module gate. Hides a disabled module route for the school;
 * the backend enforces the same rule independently.
 */
export default function FeatureGuard({ moduleKey, children }) {
  const { school } = useAuth();
  const [allowed, setAllowed] = useState(null);

  useEffect(() => {
    let alive = true;
    setAllowed(null);
    fetchMyFeatures(true).then((mods) => {
      if (!alive) return;
      if (!mods) {
        setAllowed(true); // backend refuses if truly disabled
        return;
      }
      setAllowed(mods.some((m) => m.module_key === moduleKey));
    });
    return () => {
      alive = false;
    };
  }, [moduleKey, school?.id]);

  if (allowed === null) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }
  if (!allowed) return <Navigate to="/dashboard" replace />;
  return children;
}
