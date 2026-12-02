import React from 'react';
import { Megaphone } from 'lucide-react';
import NoticesManager from '../components/NoticesManager';

/** Communication → Notice Board: publish/edit notices shown on the website. */
export default function NoticesPage() {
  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Megaphone className="w-6 h-6 text-brand-600" />
          Notice Board
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Read, publish, edit or remove notices. Every change goes live on your school website instantly.
        </p>
      </div>
      <NoticesManager />
    </div>
  );
}
