import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Home, Loader2, MapPin, Phone, Pill, Printer, Search, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api/client';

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
  const [y, m] = String(value).split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return m ? `${names[Number(m) - 1] || m} ${y}` : value;
}

export default function PublicPharmacyCatalogPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const token = params.get('t') || '';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const qs = token ? `?t=${encodeURIComponent(token)}` : '';
    apiFetch(`/public/pharmacy/${encodeURIComponent(slug || '')}/catalog${qs}`)
      .then((res) => {
        if (alive) {
          setData(res);
          setError('');
        }
      })
      .catch((err) => {
        if (alive) setError(err.message || 'Price list not available');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug, token]);

  const settings = data?.settings || {};
  const rows = data?.rows || [];
  const categories = useMemo(
    () => Array.from(new Set(rows.map((r) => r.category).filter(Boolean))),
    [rows]
  );
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((row) => {
      if (category && row.category !== category) return false;
      if (!term) return true;
      return [row.name, row.brand, row.category, row.pack_size].some((v) => String(v || '').toLowerCase().includes(term));
    });
  }, [rows, q, category]);

  const accent = THEMES[String(data?.store?.theme_color || '').toLowerCase()] || (String(data?.store?.theme_color || '').startsWith('#') ? data.store.theme_color : THEMES.royal);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading price list…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <Pill className="mx-auto mb-3 h-8 w-8 text-slate-300" />
          <h1 className="text-base font-bold text-slate-900">Price list unavailable</h1>
          <p className="mt-1 text-xs text-slate-500">{error || 'This store has not published its price list yet.'}</p>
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
              <img src={store.logo_url} alt={store.name} className="h-10 w-10 rounded-xl object-contain" />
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
        <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">{settings.title || 'Public Price List'}</h2>
              <p className="text-[11px] text-slate-500">
                {data.row_count} medicine{data.row_count === 1 ? '' : 's'} · published{' '}
                {data.published_at ? new Date(data.published_at).toLocaleDateString('en-IN') : 'recently'}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
              <ShieldCheck className="h-3 w-3" /> Store verified
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search medicine or company…"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 pl-8 text-xs outline-none focus:border-slate-400"
              />
            </div>
          </div>

          {categories.length > 1 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCategory('')}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold ${category === '' ? 'text-white' : 'bg-slate-100 text-slate-600'}`}
                style={category === '' ? { backgroundColor: accent } : undefined}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold ${category === cat ? 'text-white' : 'bg-slate-100 text-slate-600'}`}
                  style={category === cat ? { backgroundColor: accent } : undefined}
                >
                  {cat}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="hidden grid-cols-12 gap-2 bg-slate-50 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wide text-slate-400 sm:grid">
            <div className={settings.expiry ? 'col-span-4' : 'col-span-6'}>Medicine</div>
            <div className="col-span-2">Pack</div>
            {settings.expiry ? <div className="col-span-2">Expiry</div> : null}
            {settings.stock_qty ? <div className="col-span-2">Stock</div> : null}
            <div className="col-span-2 text-right">Rate</div>
          </div>
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">No medicine matches this search.</div>
          ) : (
            filtered.map((row) => (
              <div key={row.id} className="border-b border-slate-50 px-4 py-3 last:border-0">
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className={settings.expiry ? 'col-span-12 sm:col-span-4' : 'col-span-12 sm:col-span-6'}>
                    <div className="text-xs font-bold text-slate-900">{row.name}</div>
                    <div className="text-[10px] text-slate-500">{row.brand || '—'}</div>
                  </div>
                  <div className="col-span-6 text-[11px] text-slate-600 sm:col-span-2">
                    {row.category || '—'}
                    {row.pack_size ? ` · ${row.pack_size}` : ''}
                  </div>
                  {settings.expiry ? (
                    <div className="col-span-6 text-[11px] text-slate-600 sm:col-span-2">
                      {row.nearest_expiry ? `Exp ${dateLabel(row.nearest_expiry)}` : '—'}
                    </div>
                  ) : null}
                  {settings.stock_qty ? (
                    <div className="col-span-6 text-[11px] sm:col-span-2">
                      {row.stock > 0 ? (
                        <span className="font-semibold text-emerald-700">{row.stock} available</span>
                      ) : (
                        <span className="font-semibold text-rose-600">Out of stock</span>
                      )}
                    </div>
                  ) : null}
                  <div className="col-span-6 text-right sm:col-span-2">
                    <div className="text-sm font-bold text-slate-900">{money(row.sale_rate ?? row.mrp)}</div>
                    {settings.mrp && row.mrp && Number(row.mrp) !== Number(row.sale_rate) ? (
                      <div className="text-[10px] text-slate-400 line-through">{money(row.mrp)}</div>
                    ) : null}
                    {settings.purchase_rate && row.purchase_rate !== undefined ? (
                      <div className="text-[10px] text-slate-400">cost {money(row.purchase_rate)}</div>
                    ) : null}
                  </div>
                </div>
                {Array.isArray(row.batches) && row.batches.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {row.batches.map((batch, index) => (
                      <span key={index} className="rounded-full bg-slate-50 px-2 py-0.5 text-[10px] text-slate-500">
                        {settings.batch_no && batch.batch_no ? `Batch ${batch.batch_no}` : 'Batch'}
                        {settings.expiry && batch.expiry ? ` · exp ${dateLabel(batch.expiry)}` : ''}
                        {settings.stock_qty && batch.stock !== undefined ? ` · ${batch.stock}` : ''}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>

        <p className="mt-3 text-center text-[10px] leading-relaxed text-slate-400">
          {settings.note || 'Prices updated by the store. Ask the counter for availability.'}
          <br />
          This list is published by {store.name} for customer transparency. Prescription medicines are sold only against a valid prescription.
        </p>
      </main>
    </div>
  );
}
