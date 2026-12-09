import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';

/**
 * Ask to move up a tier. Self-serve tenants cannot assign themselves a paid plan,
 * so this posts an upgrade request (a sales lead) which the platform desk is
 * emailed about immediately.
 *
 * When a payment provider is configured the same dialog offers "Pay now"; while
 * payments are disabled (the shipped default) it is a plain request form.
 */
function planPrice(plan) {
  if (plan.custom_price) return 'Custom';
  const price = Number(plan.price || 0);
  return price === 0 ? 'Free' : `₹${price.toLocaleString('en-IN')}`;
}

export default function UpgradeDialog({ open, onClose, defaultPlan = 'growth' }) {
  const [planCode, setPlanCode] = useState(defaultPlan);
  const [plans, setPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [payments, setPayments] = useState({ configured: false });
  const [cycle, setCycle] = useState('monthly');
  const [quote, setQuote] = useState(null);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteError, setQuoteError] = useState('');

  useEffect(() => {
    if (!open) return;
    setPlanCode(defaultPlan === 'free' ? 'growth' : defaultPlan);
    setSent(false);
  }, [open, defaultPlan]);

  // The upgrade ladder is the plan catalogue, not a copy: a price or bullet
  // edited in Billing -> Plans must appear here without a frontend deploy.
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLoadingPlans(true);
    apiFetch('/public/plans')
      .then((data) => {
        if (!alive) return;
        const rows = (Array.isArray(data?.plans) ? data.plans : []).filter(
          (plan) => plan && plan.code !== 'free',
        );
        setPlans(rows);
        if (rows.length && !rows.some((plan) => plan.code === planCode)) {
          setPlanCode(rows[0].code);
        }
      })
      .catch(() => {
        if (alive) setPlans([]);
      })
      .finally(() => {
        if (alive) setLoadingPlans(false);
      });
    return () => {
      alive = false;
    };
    // `planCode` is intentionally not a dependency: this runs once per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    apiFetch('/billing/payment-config')
      .then((data) => {
        if (alive) setPayments(data || { configured: false });
      })
      .catch(() => {
        if (alive) setPayments({ configured: false });
      });
    return () => {
      alive = false;
    };
  }, [open]);

  // The price the client sees comes from the server's proration maths, never from
  // a second implementation here: credit, charge, tax and the new renewal date
  // are all decided by the engine.
  useEffect(() => {
    if (!open) return undefined;
    const plan = plans.find((p) => p.code === planCode);
    if (!plan?.id) {
      setQuote(null);
      return undefined;
    }
    let alive = true;
    setQuoteBusy(true);
    setQuoteError('');
    apiFetch(`/billing/me/plan-change/quote?plan_id=${plan.id}&billing_cycle=${encodeURIComponent(cycle)}`)
      .then((data) => {
        if (alive) setQuote(data?.ok ? data : null);
      })
      .catch(() => {
        if (!alive) return;
        setQuote(null);
        setQuoteError('Could not price this change right now.');
      })
      .finally(() => {
        if (alive) setQuoteBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [open, planCode, cycle, plans]);

  if (!open) return null;

  const chosen = plans.find((p) => p.code === planCode) || plans[0] || { code: planCode, name: 'your plan' };
  const cycles = Array.from(
    new Map(plans.filter((p) => p.billing_cycle).map((p) => [p.billing_cycle, p.billing_cycle_label || p.billing_cycle])),
  );

  async function confirmChange() {
    const plan = plans.find((p) => p.code === planCode);
    if (!plan?.id) return;
    setBusy(true);
    try {
      const result = await apiFetch('/billing/me/plan-change', {
        method: 'POST',
        body: JSON.stringify({ plan_id: plan.id, billing_cycle: cycle, confirm: true, note: note.trim() }),
      });
      if (result?.status === 'applied') {
        toast.success(`${plan.name} is active now.`);
      } else if (result?.status === 'scheduled') {
        toast.success(`You will move to ${plan.name} on your next renewal.`);
      } else {
        toast.success('Change confirmed. Complete the payment to activate it.');
      }
      setSent(true);
    } catch (err) {
      toast.error(err.message || 'Could not confirm this change.');
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    try {
      await apiFetch('/billing/me/upgrade-request', {
        method: 'POST',
        body: JSON.stringify({ plan_code: planCode, phone: phone.trim(), note: note.trim() }),
      });
      setSent(true);
      toast.success('Request sent. Our team will call you shortly.');
    } catch (err) {
      toast.error(err.message || 'Could not send the request.');
    } finally {
      setBusy(false);
    }
  }

  async function payNow() {
    setBusy(true);
    try {
      const data = await apiFetch(`/billing/checkout/${planCode}`, { method: 'POST' });
      if (data?.checkout_url) {
        window.location.href = data.checkout_url;
        return;
      }
      toast.message('Payment is being set up. Send a request and our team will activate it.');
    } catch (err) {
      toast.error(err.message || 'Payment is not enabled yet.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="relative w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 rounded-full bg-slate-100 p-1.5 text-slate-500 hover:bg-slate-200"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        {sent ? (
          <div className="py-8 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <h3 className="mt-3 text-base font-black text-slate-900">Request received</h3>
            <p className="mt-1 text-xs text-slate-500">
              {chosen?.name ? `${chosen.name} — ` : ''}we have recorded your request. Nothing changes on your account
              until it is confirmed.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
            >
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-brand-600" />
              <h3 className="text-base font-black text-slate-900">Upgrade your plan</h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Pick the plan you need. Our team activates it for you.
            </p>

            <div className="mt-3 space-y-2">
              {loadingPlans && !plans.length ? (
                <p className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-[11px] text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading plans…
                </p>
              ) : null}
              {!loadingPlans && !plans.length ? (
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-700">
                  Plans could not be loaded. Send a request and our team will help you choose.
                </p>
              ) : null}
              {plans.map((plan) => {
                const active = plan.code === planCode;
                const lines = Array.isArray(plan.enforced_lines) ? plan.enforced_lines.slice(0, 4) : [];
                return (
                  <button
                    key={plan.code}
                    type="button"
                    onClick={() => setPlanCode(plan.code)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-200'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black text-slate-900">{plan.name}</span>
                      <span className="text-xs font-bold text-slate-700">{planPrice(plan)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                      {lines.map((line) => (
                        <span key={line} className="flex items-center gap-1 text-[11px] text-slate-500">
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" /> {line}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-slate-600">Billing cycle</span>
                <select
                  value={cycle}
                  onChange={(e) => setCycle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-brand-400 focus:outline-none"
                >
                  {cycles.length ? (
                    cycles.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))
                  ) : (
                    <option value="monthly">Monthly</option>
                  )}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-slate-600">Phone</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Number we can call"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-brand-400 focus:outline-none"
                />
              </label>
            </div>

            {quoteBusy ? (
              <p className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-[11px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Pricing this change…
              </p>
            ) : null}

            {!quoteBusy && quote ? (
              <div className="mt-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-brand-800">
                  <span>
                    {quote.change_type === 'upgrade'
                      ? 'Upgrade now'
                      : quote.change_type === 'downgrade'
                        ? 'Switch at renewal'
                        : quote.change_type === 'cycle_change'
                          ? 'Change billing cycle'
                          : 'Renewal'}
                  </span>
                  <span>{quote.prorated ? `${quote.days_left} of ${quote.days_total} days left` : 'Full period'}</span>
                </div>
                <ul className="mt-2 space-y-1">
                  {(quote.lines || []).map((line) => (
                    <li
                      key={`${line.kind}-${line.label}`}
                      className={`flex items-center justify-between text-[11px] ${
                        line.kind === 'total' ? 'border-t border-brand-200 pt-1 font-bold text-slate-900' : 'text-slate-600'
                      }`}
                    >
                      <span>{line.label}</span>
                      <span className={line.amount_minor < 0 ? 'text-emerald-700' : ''}>
                        {line.amount_minor < 0 ? '−' : ''}₹{Math.abs(line.amount).toLocaleString('en-IN')}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[10px] text-slate-500">
                  {quote.effective_on > new Date().toISOString().slice(0, 10)
                    ? `Effective ${quote.effective_on}, then renews ${quote.renewal_on}.`
                    : `Active today, renews ${quote.renewal_on}.`}
                </p>
              </div>
            ) : null}

            {!quoteBusy && quoteError ? (
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-700">{quoteError}</p>
            ) : null}

            <div className="mt-3 grid grid-cols-1 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-slate-600">Note (optional)</span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="What do you need?"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-brand-400 focus:outline-none"
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              {payments?.configured && (
                <button
                  type="button"
                  onClick={payNow}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-brand-300 px-4 py-2 text-xs font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Pay now
                </button>
              )}
              <button
                type="button"
                onClick={quote ? confirmChange : submit}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {quote
                  ? quote.total_minor > 0
                    ? `Confirm and pay ₹${(quote.total_minor / 100).toLocaleString('en-IN')}`
                    : 'Confirm change'
                  : 'Send request'}
              </button>
            </div>
            <p className="mt-2 text-[10px] text-slate-400">
              {payments?.configured
                ? 'Card payments are enabled. You can also ask our team to set it up.'
                : 'Online payment is coming soon — for now our team activates paid plans for you.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
