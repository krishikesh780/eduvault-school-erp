import React, { useMemo } from 'react';
import { Megaphone } from 'lucide-react';
import NoticesManager from '../components/NoticesManager';
import { useAuth } from '../context/AuthContext';
import { byKey, labelFor, useCatalog } from '../lib/catalog';
import { noticeCopy } from '../lib/noticeCopy';

/**
 * Communication → Notice Board. Title/description follow the client's business
 * category (a gym gets "Studio Updates", a firm "Deadlines & Client Updates"),
 * and the module label stays whatever Super Admin set for that vertical.
 */
export default function NoticesPage() {
  const { school } = useAuth();
  const { items } = useCatalog();
  const category = school?.business_category || 'school';
  const copy = useMemo(() => noticeCopy(category), [category]);
  const label = useMemo(
    () => labelFor(items, category, 'notices', '') || copy.board_label,
    [items, category, copy.board_label],
  );
  const catalogRow = useMemo(() => byKey(items, category), [items, category]);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Megaphone className="w-6 h-6 text-brand-600" />
          {label}
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">{copy.intro}</p>
      </div>
      <NoticesManager catalogRow={catalogRow} />
    </div>
  );
}
