// DB-backed business-vertical catalog (single source of truth).
//
// Every hardcoded category array/matrix in the app reads from here now, so a new
// industry is a Super Admin row (Website Themes → Categories), never a deploy.
// Falls back to the local seed constant if the API is unreachable, so offline
// dev and first paint never break.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { SITE_CATEGORIES } from './siteCategories';

const BASE_MODULES = ['overview', 'website', 'notices', 'inquiries', 'staff'];

const FALLBACK = SITE_CATEGORIES.map((c, i) => ({
  key: c.id,
  label: c.label,
  short: c.hint,
  blurb: '',
  emoji: '',
  edu: ['school', 'coaching', 'university'].includes(c.id),
  sort_order: (i + 1) * 10,
  is_active: true,
  module_keys: [],
  module_labels: {},
  module_groups: {},
  modules: ['overview', 'website', 'notices', 'inquiries', 'staff'],
}));

let cache = null;
let inflight = null;
const listeners = new Set();

function publish(items) {
  cache = items;
  listeners.forEach((fn) => fn(items));
}

function normalize(item) {
  const moduleKeys = item.module_keys || item.modules || [];
  const merged = ['overview', ...moduleKeys, ...BASE_MODULES];
  return {
    ...item,
    key: item.key,
    module_keys: item.module_keys || [],
    module_labels: item.module_labels || {},
    module_groups: item.module_groups || {},
    modules: [...new Set(merged)].filter((k) => k !== 'overview' || moduleKeys.length === 0 || true),
  };
}

export function loadCatalog() {
  if (cache) return Promise.resolve(cache);
  if (inflight) return inflight;
  inflight = apiFetch('/public/catalog')
    .then((data) => {
      const items = (data?.items || []).map(normalize);
      publish(items.length ? items : FALLBACK);
      return cache;
    })
    .catch(() => {
      publish(FALLBACK);
      return cache;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function catalogSnapshot() {
  return cache || FALLBACK;
}

/** Subscribe to the catalog; refetches once per session (module-level cache). */
export function useCatalog() {
  const [items, setItems] = useState(cache || FALLBACK);

  useEffect(() => {
    let alive = true;
    const listener = (next) => {
      if (alive) setItems(next);
    };
    listeners.add(listener);
    loadCatalog().then((next) => {
      if (alive && next) setItems(next);
    });
    return () => {
      alive = false;
      listeners.delete(listener);
    };
  }, []);

  const refresh = useCallback(() => {
    cache = null;
    return loadCatalog();
  }, []);

  return { items, refresh };
}

export function byKey(items, key) {
  const id = String(key || 'school').toLowerCase();
  return (items || catalogSnapshot()).find((c) => c.key === id) || null;
}

/** Module keys this vertical gets (its own list + the shared base). */
export function moduleKeysFor(items, key) {
  const row = byKey(items, key);
  if (!row) return ['overview', 'website', 'notices', 'inquiries', 'staff'];
  const keys = [...(row.module_keys || []), ...BASE_MODULES];
  return [...new Set(keys)];
}

export function labelFor(items, key, moduleKey, fallback = '') {
  const row = byKey(items, key);
  return row?.module_labels?.[moduleKey] || fallback;
}

export function groupsFor(items, key) {
  const row = byKey(items, key);
  return row?.module_groups || {};
}

export function categoryLabelFor(items, key) {
  return byKey(items, key)?.label || '';
}

export function isEduCategory(items, key) {
  return Boolean(byKey(items, key)?.edu);
}

export default useCatalog;
