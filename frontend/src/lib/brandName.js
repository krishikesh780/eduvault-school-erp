import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

/**
 * One source of truth for the platform brand name (Super Admin → My Website).
 * Any component that renders the brand name reads it from here, so renaming the
 * brand once updates the login page, sidebars, footers and public site copy.
 */
const STORAGE_KEY = 'eduvault_brand_name';
const FALLBACK = 'SmartWeb';

let current =
  (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY)) || FALLBACK;
if (current === 'EduVault') current = FALLBACK;
const listeners = new Set();
let inflight = null;

export function getBrandName() {
  return current;
}

export function setBrandName(name) {
  const next = String(name || '').trim() || FALLBACK;
  if (next === current) return;
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {}
  if (typeof document !== 'undefined' && document.title.includes(FALLBACK)) {
    document.title = document.title.split(FALLBACK).join(next);
  }
  listeners.forEach((fn) => fn(next));
}

/** Swap the old default brand token inside any saved copy for the live brand name. */
export function brandText(text) {
  if (typeof text !== 'string') return text;
  return text.split('EduVault').join(current).split(FALLBACK).join(current);
}

export function refreshBrandName() {
  inflight = null;
  return loadBrandName();
}

export function loadBrandName() {
  if (inflight) return inflight;
  inflight = apiFetch('/public/saas-site')
    .then((res) => {
      const name = res?.content?.brand?.name || res?.brand?.name;
      if (name) setBrandName(name);
      return current;
    })
    .catch(() => {
      inflight = null;
      return current;
    });
  return inflight;
}

export function useBrandName() {
  const [name, setName] = useState(current);
  useEffect(() => {
    listeners.add(setName);
    loadBrandName();
    return () => listeners.delete(setName);
  }, []);
  return name;
}

export default useBrandName;
