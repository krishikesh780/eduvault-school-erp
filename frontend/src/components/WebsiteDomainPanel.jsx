import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, ExternalLink, Globe, Loader2, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import UpgradeDialog from './UpgradeDialog';

const STATUS = {
  none: { label: 'No domain yet', tone: 'bg-slate-100 text-slate-600 border-slate-200' },
  pending_dns: { label: 'Waiting for DNS', tone: 'bg-amber-50 text-amber-700 border-amber-200' },
  misconfigured: { label: 'Records do not match', tone: 'bg-orange-50 text-orange-700 border-orange-200' },
  verified_ssl: { label: 'Live with SSL', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  provisioning: { label: 'Provisioning SSL', tone: 'bg-sky-50 text-sky-700 border-sky-200' },
};

export default function WebsiteDomainPanel() {
  const [data, setData] = useState(null);
  const [domain, setDomain] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await apiFetch('/website/me/domain');
        if (alive) {
          setData(res || null);
          setDomain(res?.custom_domain || '');
        }
      } catch {
        if (alive) setData(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const quota = data?.quota || {};
  // A tenant that already owns a domain keeps the form open: the slot is used by
  // its own domain, so editing it must not look like an upgrade wall.
  const blocked = !data?.custom_domain && (quota.assigned === false || quota.allowed === false);
  const status = STATUS[data?.domain_status] || STATUS.none;
  const records = data?.dns?.records || [];

  async function connect() {
    setSaving(true);
    try {
      const res = await apiFetch('/website/me/domain', {
        method: 'PUT',
        body: JSON.stringify({ custom_domain: domain.trim() }),
      });
      setData(res);
      setDomain(res?.custom_domain || '');
      toast.success(res?.message || 'Domain saved.');
    } catch (err) {
      toast.error(err?.message || 'Could not save the domain.');
      if (err?.status === 402) setUpgradeOpen(true);
    } finally {
      setSaving(false);
    }
  }

  async function recheck() {
    setChecking(true);
    try {
      const res = await apiFetch('/website/me/domain/verify', { method: 'POST' });
      setData((prev) => ({ ...(prev || {}), ...res }));
      toast[res?.ok ? 'success' : 'message'](res?.message || 'Checked.');
    } catch (err) {
      toast.error(err?.message || 'Could not verify DNS.');
    } finally {
      setChecking(false);
    }
  }

  function copy(value) {
    if (!value) return;
    navigator.clipboard?.writeText(value).then(
      () => toast.success('Copied'),
      () => toast.error('Copy failed'),
    );
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading your domain…
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Globe className="w-4 h-4 text-[#1E3A8A]" />
          <h2 className="text-sm font-black text-slate-900">Custom domain</h2>
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${status.tone}`}>
            {status.label}
          </span>
          {data?.live_url && (
            <a
              href={data.live_url}
              target="_blank"
              rel="noreferrer"
              className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-[#1E3A8A] hover:underline"
            >
              Open site <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        <p className="text-[11px] text-slate-600">
          Your free address:{' '}
          {data?.subdomain_url ? (
            <a href={data.subdomain_url} target="_blank" rel="noreferrer" className="font-bold text-[#1E3A8A] hover:underline">
              {data.subdomain_url.replace(/^https?:\/\//, '')}
            </a>
          ) : (
            <span className="font-bold text-slate-800">not created yet</span>
          )}
          . A custom domain works for any business category — schools, tax &amp; accounting, pharmacy, IT &amp; consultancy and more.
        </p>

        {blocked ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 flex flex-wrap items-center gap-2">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="min-w-0 flex-1 text-[11px] font-semibold text-amber-900">
              {quota.assigned === false
                ? 'No plan is assigned to this account yet.'
                : `Your current plan allows ${quota.limit ?? 0} custom domain(s). Starter includes 1 custom domain and 5 themes.`}
            </p>
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#172f6d]"
            >
              Upgrade to Starter
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="yourbusiness.com"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-400"
            />
            <button
              type="button"
              onClick={connect}
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A8A] px-4 py-2 text-[11px] font-bold text-white hover:bg-[#172f6d] disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              {data?.custom_domain ? 'Update domain' : 'Connect domain'}
            </button>
          </div>
        )}
      </div>

      {!blocked && data?.custom_domain && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-black text-slate-900">DNS records</h3>
            <p className="text-[10px] text-slate-500">Add these at your registrar, then click Re-check.</p>
            <button
              type="button"
              onClick={recheck}
              disabled={checking}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} /> Re-check
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="text-left text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="py-1 pr-2">Type</th>
                  <th className="py-1 pr-2">Host</th>
                  <th className="py-1 pr-2">Value</th>
                  <th className="py-1">TTL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.key || `${r.type}-${r.host}`}>
                    <td className="py-1.5 pr-2 font-bold text-slate-700">{r.type}</td>
                    <td className="py-1.5 pr-2 font-mono text-slate-600">{r.host}</td>
                    <td className="py-1.5 pr-2">
                      <button
                        type="button"
                        onClick={() => copy(r.value)}
                        className="inline-flex items-center gap-1 font-mono text-slate-800 hover:text-[#1E3A8A]"
                        title="Copy value"
                      >
                        {r.value} <Copy className="w-3 h-3 shrink-0" />
                      </button>
                    </td>
                    <td className="py-1.5 text-slate-500">{r.ttl || '3600'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data?.domain_status === 'verified_ssl' && (
            <p className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" /> Domain verified — SSL is active.
            </p>
          )}
          {data?.dns?.steps?.length > 0 && (
            <ol className="list-decimal pl-4 space-y-0.5 text-[10px] text-slate-500">
              {data.dns.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
        </div>
      )}

      <UpgradeDialog open={upgradeOpen} onClose={() => setUpgradeOpen(false)} defaultPlan="starter" />
    </div>
  );
}
