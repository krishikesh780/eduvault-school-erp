import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  ReceiptText,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import UpgradeDialog from '../components/UpgradeDialog';
import { toast } from 'sonner';

const STATUS_STYLES = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  trial: 'bg-blue-50 text-blue-700 border-blue-200',
  past_due: 'bg-amber-50 text-amber-700 border-amber-200',
  paused: 'bg-slate-100 text-slate-600 border-slate-200',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

const SOURCE_LABELS = {
  signup: 'Signup',
  payment: 'Online payment',
  admin: 'Platform team',
  backfill: 'Earlier plan',
  expiry: 'Plan expired',
};

function money(amount, currency = 'INR') {
  if (!Number(amount)) return 'Free';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(Number(amount));
  } catch {
    return `₹${Number(amount).toLocaleString('en-IN')}`;
  }
}

function dateText(value) {
  if (!value) return '—';
  const parsed = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * My Orders — the plans this client has actually received.
 *
 * Reads `/billing/me/orders`, which is tenant-filtered server-side, so this page
 * can never show another school's history. Pending upgrade requests are leads and
 * do not appear here: an order means a plan was granted.
 */
export default function MyOrdersPage() {
  const { school } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const load = () => {
    setLoading(true);
    apiFetch('/billing/me/orders')
      .then((res) => {
        setData(res || { orders: [], summary: {} });
        setError('');
      })
      .catch((err) => setError(err?.message || 'Could not load your orders.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, [school?.id]);

  const orders = Array.isArray(data?.orders) ? data.orders : [];
  const summary = data?.summary || {};
  const sub = data?.subscription || {};
  const currentPlan = sub.plan_name || school?.plan_name || 'No plan';
  const currentCode = (sub.plan_code || school?.plan_code || '').toLowerCase();
  const stats = useMemo(
    () => [
      { label: 'Orders', value: summary.count || orders.length || 0, icon: ReceiptText },
      { label: 'Current plan', value: currentPlan, icon: Sparkles },
      {
        label: 'Paid so far',
        value: money(summary.total_paid || 0, summary.currency || 'INR'),
        icon: CreditCard,
      },
    ],
    [orders.length, summary, currentPlan],
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <ReceiptText className="h-6 w-6 text-brand-600" /> My Orders
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Every plan your account has received — when it started, what it costs and what renews next.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setUpgradeOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-brand-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
          >
            <ArrowUpRight className="h-3.5 w-3.5" /> Upgrade plan
          </button>
        </div>
      </div>

      {sub.expiry_state === 'grace' ? (
        <div className="flex flex-wrap items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-amber-900">Payment overdue — full access until {dateText(sub.grace_ends_on)}</div>
            <p className="mt-0.5 text-[11px] text-amber-800">
              Nothing is switched off yet. Renew before the grace window ends, or the account will move to the Free plan
              automatically — your website, students and data stay safe.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setUpgradeOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
          >
            <ArrowUpRight className="h-3.5 w-3.5" /> Renew now
          </button>
        </div>
      ) : null}

      {sub.pending_change ? (
        <div className="flex flex-wrap items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-brand-900">
              Switching to {sub.pending_change.to_plan_name} on {dateText(sub.pending_change.effective_on)}
            </div>
            <p className="mt-0.5 text-[11px] text-brand-800">
              Your current plan stays active until then, so nothing is lost and nothing is charged twice.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                await apiFetch(`/billing/me/plan-change/${sub.pending_change.id}`, { method: 'DELETE' });
                toast.success('Scheduled change cancelled.');
                load();
              } catch (err) {
                toast.error(err.message || 'Could not cancel this change.');
              }
            }}
            className="rounded-full border border-brand-300 px-3 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-100"
          >
            Cancel change
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
              <stat.icon className="h-3.5 w-3.5" /> {stat.label}
            </div>
            <div className="mt-1 truncate text-lg font-black text-slate-900">{stat.value}</div>
          </div>
        ))}
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <div>
            <div className="font-bold">Orders could not be loaded</div>
            <div className="mt-0.5">{error}</div>
          </div>
        </div>
      ) : null}

      {loading && !orders.length ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your orders…
        </div>
      ) : null}

      {!loading && !error && !orders.length ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <ReceiptText className="mx-auto h-8 w-8 text-slate-300" />
          <h3 className="mt-2 text-sm font-bold text-slate-800">No orders yet</h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            {currentCode === 'free'
              ? 'You are on the Free plan. Your first order appears here the moment a plan is activated on your account.'
              : 'A plan appears here once our team activates it for your account.'}
          </p>
          <button
            type="button"
            onClick={() => setUpgradeOpen(true)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
          >
            <Sparkles className="h-3.5 w-3.5" /> Choose a plan
          </button>
        </div>
      ) : null}

      {orders.length ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="hidden grid-cols-12 gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-500 sm:grid">
            <span className="col-span-2">Order</span>
            <span className="col-span-3">Plan</span>
            <span className="col-span-2">Started</span>
            <span className="col-span-2">Renews</span>
            <span className="col-span-2 text-right">Amount</span>
            <span className="col-span-1 text-right">Status</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {orders.map((order) => (
              <li
                key={order.id}
                className="grid grid-cols-2 gap-2 px-4 py-3 text-xs sm:grid-cols-12 sm:items-center"
              >
                <div className="col-span-2 sm:col-span-2">
                  <div className="font-mono font-bold text-slate-800">{order.order_no}</div>
                  <div className="text-[10px] text-slate-400">
                    {SOURCE_LABELS[order.source] || order.source}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <div className="font-bold text-slate-900">{order.plan_name || order.plan_code}</div>
                  <div className="text-[10px] capitalize text-slate-400">
                    {order.billing_cycle_label}
                    {order.change_type === 'upgrade' && order.from_plan_code
                      ? ` · upgraded from ${order.from_plan_code}`
                      : ''}
                    {order.change_type === 'cycle_change' ? ' · cycle change' : ''}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[10px] font-semibold uppercase text-slate-400 sm:hidden">Started</div>
                  <span className="text-slate-600">{dateText(order.started_on)}</span>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[10px] font-semibold uppercase text-slate-400 sm:hidden">Renews</div>
                  <span className="inline-flex items-center gap-1 text-slate-600">
                    <Clock className="h-3 w-3 text-slate-300" />
                    {order.renews_on ? dateText(order.renews_on) : '—'}
                  </span>
                </div>
                <div className="sm:col-span-2 sm:text-right">
                  <div className="text-[10px] font-semibold uppercase text-slate-400 sm:hidden">Amount</div>
                  <span className="font-bold text-slate-900">{money(order.price, order.currency)}</span>
                  {Number(order.credit_minor) > 0 ? (
                    <div className="text-[10px] font-semibold text-emerald-700">
                      {money(order.credit / 1, order.currency)} credit applied
                    </div>
                  ) : null}
                </div>
                <div className="sm:col-span-1 sm:text-right">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold capitalize ${
                      STATUS_STYLES[order.status] || STATUS_STYLES.active
                    }`}
                  >
                    {order.status === 'active' ? <CheckCircle2 className="h-2.5 w-2.5" /> : null}
                    {String(order.status || 'active').replace('_', ' ')}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="text-[11px] text-slate-400">
        Orders are a record of plans activated on your account. Upgrades you request but have not been
        given yet do not appear until activation.
      </p>

      <UpgradeDialog open={upgradeOpen} onClose={() => setUpgradeOpen(false)} defaultPlan="growth" />
    </div>
  );
}
