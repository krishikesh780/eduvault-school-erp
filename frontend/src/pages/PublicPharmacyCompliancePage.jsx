import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, Building2, FileBadge, Home, Loader2, MapPin, Phone, Pill, Printer, Search, ShieldCheck, UserRound } from 'lucide-react';
import { apiFetch, resolveMediaUrl } from '../api/client';

const THEMES = {
  royal: '#1e3a8a',
  emerald: '#0f5132',
  crimson: '#881337',
  indigo: '#312e81',
};

function money(value) {
  return `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function dateLabel(value) {
  if (!value) return '';
  const [y, m, d] = String(value).split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (m && d) return `${Number(d)} ${names[Number(m) - 1] || m} ${y}`;
  if (m) return `${names[Number(m) - 1] || m} ${y}`;
  return value;
}

function Card({ icon: Icon, title, children }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mb-2 flex items-center gap-2">
        <Icon className="h-4 w-4 text-slate-400" />
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      </div>
      <div className="space-y-1 text-[12px] text-slate-600">{children}</div>
    </div>
  );
}

export default function PublicPharmacyCompliancePage() {
  const { slug } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    apiFetch(`/public/pharmacy/${encodeURIComponent(slug || '')}/compliance`)
      .then((res) => {
        if (alive) {
          setData(res);
          setError('');
        }
      })
      .catch((err) => {
        if (alive) setError(err.message || 'Compliance details not available');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  const rows = data?.rows || [];
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) =>
      [row.name, row.generic_name, row.brand, row.category, row.pack_size].some((v) => String(v || '').toLowerCase().includes(term))
    );
  }, [rows, q]);

  const accent = THEMES[String(data?.store?.theme_color || '').toLowerCase()] || (String(data?.store?.theme_color || '').startsWith('#') ? data.store.theme_color : THEMES.royal);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading compliance details…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <Pill className="mx-auto mb-3 h-8 w-8 text-slate-300" />
          <h1 className="text-base font-bold text-slate-900">Compliance details unavailable</h1>
          <p className="mt-1 text-xs text-slate-500">{error || 'This store has not published its compliance details yet.'}</p>
          {slug ? (
            <Link
              to={`/pharmacy/${encodeURIComponent(slug)}`}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Home className="h-3.5 w-3.5" /> Back to store home
            </Link>
          ) : null}
        </div>
      </div>
    );
  }

  const store = data.store || {};
  // Every public pharmacy page needs a way back to the store site itself.
  const homeHref = `/pharmacy/${encodeURIComponent(store.slug || slug || '')}`;
  const comp = data.compliance || {};
  const hospital = !!data.is_hospital_pharmacy;

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <header className="border-b border-slate-200 bg-white" style={{ borderTopColor: accent, borderTopWidth: 4 }}>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <Link
            to={homeHref}
            title={`${store.name || 'Store'} home`}
            className="flex items-center gap-3 hover:opacity-85"
          >
            {store.logo_url ? (
              <img src={resolveMediaUrl(store.logo_url)} alt={store.name} className="h-10 w-10 rounded-xl object-contain" />
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-xl text-white" style={{ backgroundColor: accent }}>
                <Pill className="h-5 w-5" />
              </div>
            )}
            <div>
              <h1 className="text-base font-bold text-slate-900">{store.name}</h1>
              <div className="flex flex-wrap items-center gap-x-3 text-[11px] text-slate-500">
                {store.city ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" /> {store.city}
                  </span>
                ) : null}
                {store.phone ? (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3 w-3" /> {store.phone}
                  </span>
                ) : null}
              </div>
            </div>
          </Link>
          <div className="no-print flex items-center gap-2">
            <Link
              to={homeHref}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Home className="h-3.5 w-3.5" /> Home
            </Link>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5">
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
            <ShieldCheck className="h-3 w-3" /> UP FSDA compliant disclosure
          </div>
          {hospital ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-sky-700">
              <BadgeCheck className="h-3 w-3" /> Hospital pharmacy · PTR / PTC disclosed
            </span>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card icon={FileBadge} title="Drug Licence">
            <div>
              <span className="font-semibold text-slate-900">{comp.dl_number || '—'}</span>
              {comp.dl_form ? <span className="ml-1 text-[10px] text-slate-400">Form {comp.dl_form}</span> : null}
            </div>
            {comp.dl_holder_name ? <div>{comp.dl_holder_name}</div> : null}
            {comp.dl_issuing_authority ? <div className="text-[11px] text-slate-400">{comp.dl_issuing_authority}</div> : null}
            {comp.dl_valid_to ? <div className="text-[11px] text-slate-400">Valid till {dateLabel(comp.dl_valid_to)}</div> : null}
            {comp.dl_cert_url ? (
              <a href={resolveMediaUrl(comp.dl_cert_url)} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-slate-700 underline">
                View certificate
              </a>
            ) : null}
          </Card>

          <Card icon={UserRound} title="Registered Pharmacist">
            {comp.pharmacist_photo_url ? (
              <img src={resolveMediaUrl(comp.pharmacist_photo_url)} alt="Registered pharmacist" className="h-16 w-16 rounded-xl border border-slate-200 object-cover" />
            ) : null}
            <div className="font-semibold text-slate-900">{comp.pharmacist_name || '—'}</div>
            {comp.pharmacist_reg_no ? <div>Reg. no: {comp.pharmacist_reg_no}</div> : null}
            {comp.pharmacist_council ? <div className="text-[11px] text-slate-400">{comp.pharmacist_council}</div> : null}
            {comp.pharmacist_valid_to ? <div className="text-[11px] text-slate-400">Valid till {dateLabel(comp.pharmacist_valid_to)}</div> : null}
          </Card>

          <Card icon={Building2} title="Licensed Premises">
            <div>{comp.premises_line1 || '—'}</div>
            {comp.premises_line2 ? <div>{comp.premises_line2}</div> : null}
            <div>
              {[comp.premises_city, comp.premises_state, comp.premises_pin].filter(Boolean).join(', ') || '—'}
            </div>
            {comp.premises_phone ? (
              <div className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Phone className="h-3 w-3" /> {comp.premises_phone}
              </div>
            ) : null}
          </Card>
        </div>

        <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Medicine Stock</h2>
              <p className="text-[11px] text-slate-500">
                {data.row_count} medicine{data.row_count === 1 ? '' : 's'} · updated weekly · last published{' '}
                {data.published_at ? new Date(data.published_at).toLocaleDateString('en-IN') : 'recently'}
              </p>
            </div>
          </div>

          <div className="mt-3">
            <div className="relative min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search brand, generic name, manufacturer…"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 pl-8 text-xs outline-none focus:border-slate-400"
              />
            </div>
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="hidden grid-cols-12 gap-2 bg-slate-50 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wide text-slate-400 sm:grid">
            <div className="col-span-4">Medicine</div>
            <div className="col-span-2">Pack</div>
            <div className="col-span-2">Expiry</div>
            <div className="col-span-1">Stock</div>
            {hospital ? <div className="col-span-3 text-right">PTR / PTC / MRP</div> : <div className="col-span-3 text-right">MRP</div>}
          </div>
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">No medicine matches this search.</div>
          ) : (
            filtered.map((row) => (
              <div key={row.id} className="border-b border-slate-50 px-4 py-3 last:border-0">
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-12 sm:col-span-4">
                    <div className="text-xs font-bold text-slate-900">{row.name}</div>
                    <div className="text-[10px] text-slate-500">
                      {row.generic_name ? `${row.generic_name} · ` : ''}
                      {row.brand || '—'}
                    </div>
                  </div>
                  <div className="col-span-6 text-[11px] text-slate-600 sm:col-span-2">
                    {row.category || '—'}
                    {row.pack_size ? ` · ${row.pack_size}` : ''}
                  </div>
                  <div className="col-span-6 text-[11px] text-slate-600 sm:col-span-2">
                    {row.nearest_expiry ? `Exp ${dateLabel(row.nearest_expiry)}` : '—'}
                  </div>
                  <div className="col-span-6 text-[11px] sm:col-span-1">
                    {row.stock > 0 ? (
                      <span className="font-semibold text-emerald-700">{row.stock}</span>
                    ) : (
                      <span className="font-semibold text-rose-600">0</span>
                    )}
                  </div>
                  <div className="col-span-6 text-right sm:col-span-3">
                    {hospital ? (
                      <div className="text-[11px]">
                        <div className="font-semibold text-slate-900">
                          PTC {money(row.sale_rate)} · PTR {money(row.purchase_rate ?? 0)}
                        </div>
                        <div className="text-[10px] text-slate-400">MRP {money(row.mrp)}</div>
                      </div>
                    ) : (
                      <div className="text-sm font-bold text-slate-900">{money(row.mrp ?? row.sale_rate)}</div>
                    )}
                  </div>
                </div>
                {Array.isArray(row.batches) && row.batches.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {row.batches.map((batch, index) => (
                      <span key={index} className="rounded-full bg-slate-50 px-2 py-0.5 text-[10px] text-slate-500">
                        {batch.batch_no ? `Batch ${batch.batch_no}` : 'Batch'}
                        {batch.expiry ? ` · exp ${dateLabel(batch.expiry)}` : ''}
                        {batch.stock !== undefined ? ` · ${batch.stock}` : ''}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>

        <p className="mt-3 text-center text-[10px] leading-relaxed text-slate-400">
          Published by {store.name} for UP FSDA transparency. Prescription medicines are sold only against a valid prescription.
          <br />
          PTR = Price to Retailer · PTC = Price to Consumer · MRP = Maximum Retail Price.
        </p>
      </main>
    </div>
  );
}
