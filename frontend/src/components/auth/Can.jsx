import usePermission from '../../hooks/usePermission';

/**
 * `<Can code="fees.collect">…</Can>` — hides UI only; the API guard is the
 * security boundary. `any` / `all` accept several codes.
 */
export default function Can({ code, any, all, fallback = null, children }) {
  const { can, canAny, canAll } = usePermission();
  let ok = true;
  if (code) ok = can(code);
  if (ok && any) ok = canAny(any);
  if (ok && all) ok = canAll(all);
  return ok ? children : fallback;
}
