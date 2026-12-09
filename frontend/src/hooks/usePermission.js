import { useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';

/**
 * Permission checks by *code* (`fees.collect`), never by role name.
 *
 * The backend re-checks every code it is sent, so this hook only decides what
 * to paint. `permissionCodes` comes from `/auth/me`; the legacy boolean map is a
 * deprecated mirror and is never consulted here.
 */
export default function usePermission() {
  const { permissionCodes = [], school } = useAuth();
  const codes = useMemo(() => new Set(permissionCodes), [permissionCodes]);
  const isOwner = school?.account_type !== 'team' && school?.account_type !== 'staff';

  const can = useCallback(
    (code) => {
      if (!code) return true;
      if (isOwner) return true;
      return codes.has(code);
    },
    [codes, isOwner],
  );

  const canAny = useCallback(
    (...wanted) => wanted.flat().filter(Boolean).some((c) => can(c)),
    [can],
  );
  const canAll = useCallback(
    (...wanted) => wanted.flat().filter(Boolean).every((c) => can(c)),
    [can],
  );

  return { can, canAny, canAll, codes: permissionCodes, isOwner };
}
