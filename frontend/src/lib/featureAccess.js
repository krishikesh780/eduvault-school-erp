import { apiFetch, getToken } from '../api/client';

let cacheToken = null;
let cachePromise = null;

const storageKey = (schoolId) => `eduvault_features_${schoolId || 'anon'}`;

/** Last server-confirmed module list, so a refresh never resurrects disabled modules. */
export function readCachedFeatures(schoolId) {
  try {
    const raw = localStorage.getItem(storageKey(schoolId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedFeatures(schoolId, modules) {
  try {
    localStorage.setItem(storageKey(schoolId), JSON.stringify(modules));
  } catch {
    /* storage unavailable — ignore */
  }
}

/**
 * Single cached source of truth for the modules the signed-in school can use.
 * Resolves to an array on success and to null when the call fails
 * (the backend still enforces every feature independently).
 */
export function fetchMyFeatures(force = false, schoolId = null) {
  const token = getToken();
  if (!force && cacheToken === token && cachePromise) return cachePromise;
  cacheToken = token;
  cachePromise = apiFetch('/features/my')
    .then((res) => {
      const modules = Array.isArray(res?.modules) ? res.modules : [];
      writeCachedFeatures(schoolId, modules);
      return modules;
    })
    .catch(() => null);
  return cachePromise;
}

export function clearFeatureCache() {
  cacheToken = null;
  cachePromise = null;
}
