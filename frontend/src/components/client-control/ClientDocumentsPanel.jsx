import React, { useEffect, useState } from 'react';
import { AlertCircle, Download, FileText, Loader2, Plus, Receipt, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../api/client';

const money = (value, currency = 'INR') => {
  const num = Number(value) || 0;
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(num);
  } catch {
    return `${currency} ${num.toFixed(0)}`;
  }
};

const dateLabel = (value) => {
  if (!value) return '—';
  const raw = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '—';
};

const STATUS_TONE = {
  paid: 'bg-emerald-50 text-emerald-700',
  partial: 'bg-amber-50 text-amber-700',
  sent: 'bg-sky-50 text-sky-700',
  draft: 'bg-slate-100 text-slate-600',
  overdue: 'bg-rose-50 text-rose-700',
  void: 'bg-slate-100 text-slate-400 line-through',
};

/** Clients → Documents: invoices & quotations for one tenant. */
export default function ClientDocumentsPanel({ schoolId }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    if (!schoolId) return;
    setBusy(true);
    apiFetch(`/admin/billing/clients/${schoolId}`)
      .then((res) => {
        setData(res);
        setError('');
      })
      .catch((e) => setError(e?.message || 'Could not load documents.'))
      .finally(() => setBusy(false));
  };

  useEffect(load, [schoolId]);

  if (error) {
    return (
      <div className="flex items-start gap-2 text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-3">
        <AlertCircle className="w-4 h-4 shrink-0" /> {error}
      </div>
    );
  }
  if (!data && busy) {
    return (
      <div className="flex items-center gap-2 text-xs text-gray-500 py-8 justify-center">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading documents…
      </div>
    );
  }

  const currency = data?.subscription?.currency || data?.client?.currency || 'INR';
  const docs = data?.documents || [];
  const totals = data?.totals || {};

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-[#1D2B4F] flex items-center gap-1.5">
          <FileText className="w-4 h-4" /> Documents &amp; invoices
        </h4>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={load}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg border border-orange-200 px-2 py-1 text-[11px] font-semibold text-[#1D2B4F] disabled:opacity-50"
            title="Refresh"
          >
            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
          </button>
          <a
            href={`/admin/billing?client=${data?.client?.school_id || ''}&new=invoice`}
            className="inline-flex items-center gap-1 rounded-lg bg-[#1D2B4F] px-2 py-1 text-[11px] font-semibold text-white"
          >
            <Plus className="w-3 h-3" /> New invoice
          </a>
          <a href="/admin/billing" className="text-[11px] font-semibold text-[#B45309] hover:underline">
            Billing desk →
          </a>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {[
          ['Outstanding', money(totals.outstanding, currency)],
          ['Lifetime billed', money(totals.lifetime_billed, currency)],
          ['Invoices', String(totals.invoice_count || 0)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-orange-200/70 bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{label}</div>
            <div className="text-xs font-semibold text-[#1D2B4F]">{value}</div>
          </div>
        ))}
      </div>

      {docs.length === 0 ? (
        <div className="text-xs text-gray-500 py-6 text-center">No invoices or quotations yet.</div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-orange-200/70 bg-white">
          <table className="min-w-full text-left text-[11px]">
            <thead className="bg-[#FFF7F2] text-[9px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Document</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Issued</th>
                <th className="px-3 py-2">Due</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">Balance</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-orange-50">
              {docs.map((doc) => (
                <tr key={doc.id} className="text-gray-600">
                  <td className="px-3 py-2 font-mono font-semibold text-[#1D2B4F]">
                    <span className="inline-flex items-center gap-1">
                      <Receipt className="w-3 h-3 text-gray-400" /> {doc.number || '—'}
                    </span>
                  </td>
                  <td className="px-3 py-2 uppercase text-[10px]">{doc.doc_type}</td>
                  <td className="px-3 py-2">{dateLabel(doc.issue_date)}</td>
                  <td className="px-3 py-2">{dateLabel(doc.due_date)}</td>
                  <td className="px-3 py-2 text-right font-semibold text-[#1D2B4F]">
                    {money(doc.total, doc.currency || currency)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {Number(doc.balance || 0) > 0 ? money(doc.balance, doc.currency || currency) : '—'}
                  </td>
                  <td className="px-3 py-2">
                    <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${STATUS_TONE[doc.status] || 'bg-orange-50 text-[#B45309]'}`}>
                      {doc.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <a
                      href={`/admin/billing?doc=${doc.id}`}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#B45309] hover:underline"
                    >
                      <Download className="w-3 h-3" /> Open
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
