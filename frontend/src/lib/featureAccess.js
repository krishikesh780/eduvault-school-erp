import { apiFetch, getToken } from '../api/client';

let cacheToken = null;
let cachePromise = null;

/**
 * Single cached source of truth for the modules the signed-in school can use.
 * Returns null when the call fails (backend still enforces every feature).
 */
export function fetchMyFeatures(force = false) {
  const token = getToken();
  if (!force && cacheToken === token && cachePromise) return cachePromise;
  cacheToken = token;
  cachePromise = apiFetch('/features/my')
    .then((res) => (Array.isArray(res?.modules) ? res.modules : []))
    .catch(() => null);
  return cachePromise;
}

export function clearFeatureCache() {
  cacheToken = null;
  cachePromise = null;
}
