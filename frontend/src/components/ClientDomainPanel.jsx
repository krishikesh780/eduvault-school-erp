import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { siteHref, sitePrefix } from '../lib/siteRoutes';
import { SAAS_ROOT_DOMAIN } from '../lib/tenantHost';

const TONE = {
  gray: 'border-gray-200 bg-gray-50 text-gray-600',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  rose: 'border-rose-200 bg-rose-50 text-rose-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

const TONE_DOT = {
  gray: 'bg-gray-400',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  emerald: 'bg-emerald-500',
};

// 'https://WWW.School.edu.in/about' -> 'school.edu.in' (same rule as the backend).
function normalizeDomainInput(raw) {
  let value = String(raw || '').trim().toLowerCase();
  if (!value) return '';
  value = value.replace(/^https?:\/\//, '').split('/')[0].split('?')[0].split('#')[0];
  value = value.split(':')[0].replace(/\.$/, '');
  if (value.startsWith('www.')) value = value.slice(4);
  return value;
}

function copyText(text, label = 'Copied') {
  if (!text) return;
  navigator.clipboard.writeText(text).then(
    () => toast.success(label),
    () => toast.error('Could not copy'),
  );
}

function StepHeader({ index, title, hint, done, active }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black ${
          done
            ? 'bg-emerald-600 text-white'
            : active
              ? 'bg-[#1D2B4F] text-white'
              : 'bg-gray-100 text-gray-400'
        }`}
      >
        {done ? '✓' : index}
      </span>
      <div className="min-w-0">
        <div className="text-[11px] font-bold text-[#1D2B4F]">{title}</div>
        {hint ? <div className="text-[10px] text-gray-500">{hint}</div> : null}
      </div>
    </div>
  );
}

/**
 * Client Control → Domain: the same guided flow as Firebase / Vercel.
 *
 * Everything the operator needs comes from the API (records issued by the
 * hosting provider, the detected registrar, the ordered steps and one honest
 * connection state), so the panel works identically for every client category.
 */
export default function ClientDomainPanel({ schoolId, category, website, onWebsiteChange }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [preview, setPreview] = useState(null);
  const [poll, setPoll] = useState(0);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showSteps, setShowSteps] = useState(true);
  // Manual DNS records are the only default path. Nameserver delegation is an
  // explicit Advanced opt-in, so the panel never asks for an NS change unasked.
  const [showNs, setShowNs] = useState(false);
  const previewTimer = useRef(null);

  const storedDomain = normalizeDomainInput(
    data?.custom_domain || website?.custom_domain || website?.requested_domain || '',
  );
  const typed = normalizeDomainInput(draft);
  const isDirty = Boolean(typed) && typed !== storedDomain;

  const load = useCallback(
    async (previewDomain, { quiet = false } = {}) => {
      if (!schoolId) return;
      if (!quiet) setLoading(true);
      try {
        const query = previewDomain ? `?domain=${encodeURIComponent(previewDomain)}` : '';
        const res = await apiFetch(`/website/admin/clients/${schoolId}/dns${query}`);
        if (previewDomain) {
          setPreview(res.dns || null);
        } else {
          setData(res);
          setDraft(res.custom_domain || '');
          setPreview(null);
          setError('');
        }
      } catch (err) {
        if (previewDomain) setPreview(null);
        else setError(err.message || 'Could not load the domain settings');
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [schoolId],
  );

  useEffect(() => {
    setData(null);
    setPreview(null);
    setDraft('');
    setPoll(0);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);

  // Preview records the moment a valid domain is typed — no "save first" dead end.
  useEffect(() => {
    if (previewTimer.current) clearTimeout(previewTimer.current);
    if (!typed || typed === storedDomain || !typed.includes('.')) {
      setPreview(null);
      return undefined;
    }
    previewTimer.current = setTimeout(() => load(typed, { quiet: true }), 550);
    return () => {
      if (previewTimer.current) clearTimeout(previewTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, storedDomain]);

  const dns = (typed && typed !== storedDomain ? preview : null) || data?.dns || null;
  const connection = dns?.connection || null;
  const records = Array.isArray(dns?.records) ? dns.records : [];
  const registrar = dns?.registrar || null;
  const delegation = dns?.delegation || null;
  const mail = dns?.mail || delegation?.mail || null;
  // Changing nameservers replaces the whole zone, so a domain that already
  // receives email would lose its MX/SPF records. Manual records stay the
  // only path offered for those domains — no opt-in exists.
  const mailBlocked = Boolean(mail?.has_mail) || Boolean(delegation?.blocked_by_mail);
  // A live domain needs no nameserver change; only offer delegation while the
  // domain is still unconnected (otherwise the Easy tab invites a risky edit).
  const canDelegate = Boolean(
    delegation?.available && (delegation?.nameservers || []).length && dns?.connection?.state !== 'connected',
  );
  // Easy is only ever shown on demand (Advanced link), never for a mail domain.
  const nsView = showNs && canDelegate && !mailBlocked;
  const checks = Array.isArray(dns?.checks) ? dns.checks : [];
  const checkByKey = useMemo(() => {
    const map = {};
    for (const c of checks) map[c.key] = c;
    return map;
  }, [checks]);

  const state = connection?.state || (storedDomain ? 'add_records' : 'not_connected');
  const connected = state === 'connected';
  // A hostname that another Firebase project still owns can never verify from here.
  const isConflict =
    state === 'conflict' ||
    String(dns?.mapping_state || '').toLowerCase() === 'conflict' ||
    String(dns?.host_state || '').toUpperCase() === 'HOST_CONFLICT' ||
    String(dns?.ownership_state || '').toUpperCase() === 'OWNERSHIP_MISMATCH';
  const tone = connection?.tone || (connected ? 'emerald' : 'gray');

  const stepsDone = useMemo(() => {
    const allOk = checks.length > 0 && checks.every((c) => c.ok);
    return {
      domain: Boolean(storedDomain),
      records: connected || allOk || state === 'ssl_issuing',
      verify: connected || allOk,
      live: connected,
    };
  }, [storedDomain, connected, checks, state]);

  const recordCopyText = useMemo(
    () => records.map((r) => `${r.type}\t${r.host}\t${r.value}\t${r.ttl || '3600'}`).join('\n'),
    [records],
  );

  // WhatsApp/email-ready instructions for a client who only sees their inbox.
  const setupMessage = useMemo(() => {
    const host = storedDomain || typed || 'your domain';
    const lines = [`${data?.school_name || 'Your website'} — ${host} connect karne ke liye:`];
    if (nsView) {
      lines.push(
        `1) ${registrar?.ns_panel_url || 'Apne domain provider'} kholein`,
        `2) Nameservers ye 2 values se replace karein: ${(delegation?.nameservers || []).join(', ')}`,
        '3) Save karke 24 ghante ke andar website live ho jayegi (SSL automatic).',
      );
    } else {
      lines.push(
        `1) ${registrar?.panel_url || 'Apne DNS provider'} kholein`,
        '2) Ye records add karein (Type / Name / Value):',
        ...records.map((r) => `   ${r.type}  ${r.host}  ${r.value}`),
        '3) Save karke 30 min baad humein bata dein.',
      );
    }
    return lines.join('\n');
  }, [data?.school_name, storedDomain, typed, nsView, registrar, delegation, records]);

  const rowState = (record) => {
    const check = checkByKey[record.key];
    if (!check) return '';
    if (record.type === 'A') {
      if ((check.found || []).includes(record.value)) return 'valid';
      return (check.found || []).length ? 'invalid' : 'waiting';
    }
    if (check.ok) return 'valid';
    return (check.found || []).length ? 'invalid' : 'waiting';
  };

  const applyResult = useCallback(
    (res) => {
      if (!res) return;
      setData((prev) => ({
        ...(prev || {}),
        custom_domain: res.custom_domain ?? prev?.custom_domain ?? '',
        domain_status: res.domain_status ?? prev?.domain_status ?? 'none',
        dns: res.dns || prev?.dns || null,
        mapping: res.mapping || prev?.mapping || {},
      }));
      onWebsiteChange?.({
        custom_domain: res.custom_domain ?? (data?.custom_domain || ''),
        domain_status: res.domain_status ?? (data?.domain_status || 'none'),
        dns_instructions: res.dns || data?.dns || null,
      });
    },
    [onWebsiteChange, data?.custom_domain, data?.domain_status, data?.dns],
  );

  // One click: save + register with hosting + write DNS + verify, server-side.
  async function connectDomain() {
    if (!schoolId) return;
    if (!typed) {
      toast.error('Enter the domain the client owns');
      return;
    }
    setBusy('connect');
    setError('');
    try {
      const res = await apiFetch(`/website/admin/clients/${schoolId}/dns/connect`, {
        method: 'POST',
        body: JSON.stringify({
          custom_domain: typed,
          // Manual records are the default; a zone is staged only from the
          // Advanced nameserver view on a domain without email.
          mode: nsView ? 'delegation' : 'manual',
        }),
      });
      applyResult({ ...res, dns: res.dns });
      setDraft(res.custom_domain || typed);
      setPreview(null);
      setPoll(0);
      if (res.ok && res.mode === 'registrar') {
        const replaced = res.removed?.length || 0;
        toast.success(
          `Connected — ${res.applied?.length || 0} record(s) written at the registrar` +
            (replaced ? `, ${replaced} conflicting record(s) replaced` : ''),
        );
      } else if (res.mode === 'delegation' && res.ok) {
        toast.success('Records staged — paste the two nameservers below at the registrar');
      } else if (res.connection?.state === 'connected') {
        toast.success('Domain is live');
      } else {
        toast.info(res.message || 'Domain saved — publish the records below');
      }
      await load(undefined, { quiet: true });
    } catch (err) {
      setError(err.message || 'Could not connect the domain');
      toast.error(err.message || 'Could not connect the domain');
    } finally {
      setBusy('');
    }
  }

  async function removeDomain() {
    if (!schoolId) return;
    setBusy('remove');
    try {
      const res = await apiFetch(`/website/admin/clients/${schoolId}/dns`, {
        method: 'PUT',
        body: JSON.stringify({ custom_domain: '' }),
      });
      applyResult(res);
      setDraft('');
      setPreview(null);
      toast.success('Custom domain removed');
      await load(undefined, { quiet: true });
    } catch (err) {
      toast.error(err.message || 'Could not remove the domain');
    } finally {
      setBusy('');
    }
  }

  const runVerify = useCallback(
    async ({ silent = false } = {}) => {
      if (!schoolId) return;
      if (!storedDomain) {
        if (!silent) toast.error('Add the domain first');
        return;
      }
      if (!silent) setBusy('verify');
      try {
        const res = await apiFetch(`/website/admin/clients/${schoolId}/dns/verify`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        setData((prev) => ({
          ...(prev || {}),
          custom_domain: prev?.custom_domain || storedDomain,
          domain_status: res.domain_status || prev?.domain_status || 'none',
          dns: res.dns || prev?.dns || null,
          mapping: res.mapping || prev?.mapping || {},
        }));
        onWebsiteChange?.({
          domain_status: res.domain_status,
          dns_last_check: res,
          dns_instructions: res.dns || null,
        });
        if (!silent) {
          if (res.ok) toast.success(res.message);
          else toast.info(res.message);
        }
      } catch (err) {
        if (!silent) toast.error(err.message || 'DNS check failed');
      } finally {
        if (!silent) setBusy('');
      }
    },
    [schoolId, storedDomain, onWebsiteChange],
  );

  async function syncHosting() {
    setBusy('sync');
    try {
      const res = await apiFetch('/website/admin/domain-mappings/reconcile', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast.success(`Hosting synced — ${res.active}/${res.checked} domains active`);
      await load(undefined, { quiet: true });
    } catch (err) {
      toast.error(err.message || 'Could not sync hosting');
    } finally {
      setBusy('');
    }
  }

  // Poll while DNS is still propagating, so the operator sees it turn green.
  useEffect(() => {
    if (!storedDomain) return undefined;
    if (!['add_records', 'propagating', 'ssl_issuing'].includes(state)) return undefined;
    if (poll >= 10) return undefined;
    const timer = setTimeout(() => {
      setPoll((p) => p + 1);
      runVerify({ silent: true });
    }, 30000);
    return () => clearTimeout(timer);
  }, [storedDomain, state, poll, runVerify]);

  function downloadCsv() {
    if (!records.length) return;
    const rows = [['Type', 'Name', 'Value', 'TTL', 'Purpose']]
      .concat(records.map((r) => [r.type, r.host, r.value, r.ttl || '3600', r.purpose || '']))
      .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([rows], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${storedDomain || 'domain'}-dns-records.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const liveUrl = data?.dns?.live_url || (connected && storedDomain ? `https://${storedDomain}` : '');
  const subdomain = data?.subdomain || website?.slug || '';
  const subdomainTarget = dns?.target || data?.hosting?.cname || '';

  if (loading) {
    return (
      <div className="rounded-xl border border-orange-100 bg-white p-6 text-center text-[11px] text-gray-500">
        <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin text-[#EE6330]" />
        Loading domain settings…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-[11px] text-rose-700">
        <div className="flex items-center gap-1.5 font-bold">
          <AlertCircle className="h-4 w-4" /> {error}
        </div>
        <button
          type="button"
          onClick={() => load()}
          className="mt-2 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[10px] font-semibold"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Header: one honest status for the whole flow */}
      <div className="rounded-xl border border-orange-100 bg-white px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-[#EE6330]" />
              <span className="text-[11px] font-bold text-[#1D2B4F]">
                {storedDomain || 'No custom domain yet'}
              </span>
              <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${TONE[tone]}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[tone]}`} />
                {connection?.label || 'Not connected'}
              </span>
              {registrar?.label ? (
                <span className="rounded-full border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[9px] font-semibold text-gray-600">
                  DNS · {registrar.label}
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 text-[10px] text-gray-500">{connection?.detail || 'Add the domain the client owns to begin.'}</div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {liveUrl ? (
              <a
                href={liveUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-[#1D2B4F] px-2 py-1 text-[10px] font-semibold text-white"
              >
                <ExternalLink className="h-3 w-3" /> Open site
              </a>
            ) : null}
            <button
              type="button"
              onClick={() => load()}
              title="Reload from the hosting provider"
              className="rounded-md border border-orange-200 p-1.5 text-gray-500 hover:text-[#EE6330]"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {[
            ['1', 'Domain', stepsDone.domain],
            ['2', 'DNS records', stepsDone.records],
            ['3', 'Verification', stepsDone.verify],
            ['4', 'Live + SSL', stepsDone.live],
          ].map(([n, label, done]) => (
            <div
              key={n}
              className={`flex items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] font-semibold ${
                done ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-gray-200 bg-gray-50 text-gray-500'
              }`}
            >
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-black ${
                  done ? 'bg-emerald-600 text-white' : 'bg-white text-gray-400 border border-gray-200'
                }`}
              >
                {done ? '✓' : n}
              </span>
              {label}
            </div>
          ))}
        </div>
      </div>

      {/* Step 1 — the domain itself */}
      <div className="rounded-xl border border-orange-100 bg-white p-3 space-y-2">
        <StepHeader index={1} title="Client domain" hint="A domain the client owns — not a platform subdomain." done={stepsDone.domain} active={!stepsDone.domain} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') connectDomain();
            }}
            placeholder="kumartax.com"
            className="flex-1 rounded-md border border-orange-200/80 bg-white px-2.5 py-1.5 font-mono text-[11px] focus:border-[#F59E0B] focus:outline-none"
          />
          <button
            type="button"
            onClick={connectDomain}
            disabled={busy === 'connect' || !typed}
            title="Save the domain, register it with hosting, write DNS where possible, then verify"
            className="inline-flex items-center justify-center gap-1 rounded-md bg-[#EE6330] px-3 py-1.5 text-[10px] font-semibold text-white hover:bg-[#d95526] disabled:opacity-40"
          >
            {busy === 'connect' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
            {busy === 'connect' ? 'Connecting…' : storedDomain ? (isDirty ? 'Re-connect' : 'Connect again') : 'Connect domain'}
          </button>
          {storedDomain ? (
            <button
              type="button"
              onClick={removeDomain}
              disabled={busy === 'remove'}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-200 px-2 py-1.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40"
            >
              {busy === 'remove' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
              Remove
            </button>
          ) : null}
        </div>
        {isDirty ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] text-amber-800">
            Showing records for <span className="font-mono font-semibold">{typed}</span> — press{' '}
            <b>Connect domain</b> to save it before checking DNS.
          </div>
        ) : null}
        {error && data ? <div className="text-[10px] font-semibold text-rose-600">{error}</div> : null}
        {isConflict ? (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-[10px] leading-relaxed text-rose-800">
            <b>This domain is still connected to another Firebase project.</b> Remove it there first
            (Firebase console → Hosting → custom domain → Remove), then press <b>Connect domain</b> again.{' '}
            <a
              href="https://console.firebase.google.com"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline"
            >
              Open Firebase console
            </a>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-gray-500">
          <span className="font-mono">{subdomain ? `${subdomain}.${SAAS_ROOT_DOMAIN}` : 'no subdomain'}</span>
          <span>·</span>
          <span className="font-mono">{subdomain ? siteHref(category, subdomain) : sitePrefix(category)}</span>
          <span className="ml-auto">
            {data?.is_published ? (
              <span className="font-semibold text-emerald-600">Website published</span>
            ) : (
              <span className="font-semibold text-amber-600">Website draft</span>
            )}
          </span>
        </div>
      </div>

      {/* Step 2 — how the records get published */}
      <div className="rounded-xl border border-orange-100 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-orange-100/70 px-3 py-2">
          <StepHeader
            index={2}
            title={nsView ? 'Change nameservers (one time)' : 'Add these records at the registrar'}
            hint={registrar?.label ? `${registrar.label} panel` : "Wherever the domain's DNS is hosted"}
            done={stepsDone.records}
            active={stepsDone.domain && !stepsDone.records}
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => copyText(setupMessage, 'Setup message copied')}
              title="Copy a ready-to-send setup message for the client"
              className="rounded-md border border-orange-200 px-2 py-1 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
            >
              Copy message
            </button>
          </div>
        </div>

        {nsView ? (
          <div className="space-y-2 px-3 py-3">
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[10px] text-emerald-900">
              <b>One paste, nothing else.</b> Replace the domain&apos;s nameservers with these two values —
              we then manage every record and the SSL certificate for you.
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {(delegation?.nameservers || []).map((ns) => (
                <div
                  key={ns}
                  className="flex flex-1 items-center gap-1 rounded-md border border-orange-200 bg-[#FFFDF9] px-2 py-1.5"
                >
                  <span className="break-all font-mono text-[11px] text-[#1D2B4F]">{ns}</span>
                  <button
                    type="button"
                    onClick={() => copyText(ns, 'Nameserver copied')}
                    className="ml-auto shrink-0 text-gray-400 hover:text-[#EE6330]"
                    title="Copy"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => copyText((delegation?.nameservers || []).join('\n'), 'Both nameservers copied')}
                className="rounded-md border border-orange-200 px-2 py-1.5 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
              >
                Copy both
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {registrar?.ns_panel_url ? (
                <a
                  href={registrar.ns_panel_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-[#1D2B4F] px-2.5 py-1 text-[10px] font-semibold text-white"
                >
                  <ExternalLink className="h-3 w-3" /> Open {registrar?.label || 'registrar'} nameservers
                </a>
              ) : null}
              <span className="text-[9px] text-gray-500">
                {delegation?.state === 'active'
                  ? 'Nameservers are live.'
                  : 'Propagation: usually 1-24 h. Auto-checks every 30 s.'}
              </span>
            </div>
            <ol className="list-decimal space-y-1 pl-4 text-[10px] leading-relaxed text-gray-600">
              {(delegation?.steps || []).map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => setShowNs(false)}
              className="text-[9px] font-semibold text-gray-400 underline hover:text-[#1D2B4F]"
            >
              Back to DNS records
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-orange-100/70 px-3 py-1.5">
              <span className="text-[9px] text-gray-500">
                Add these exactly — the values are checked character for character.
              </span>
              <div className="flex items-center gap-1.5">
                {registrar?.panel_url ? (
                  <a
                    href={registrar.panel_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-orange-200 px-2 py-1 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
                  >
                    <ExternalLink className="h-3 w-3" /> Open DNS panel
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => copyText(recordCopyText, 'All records copied')}
                  disabled={!records.length}
                  className="rounded-md border border-orange-200 px-2 py-1 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-40"
                >
                  Copy all
                </button>
                <button
                  type="button"
                  onClick={downloadCsv}
                  disabled={!records.length}
                  title="Download as CSV"
                  className="rounded-md border border-orange-200 p-1 text-gray-500 hover:text-[#EE6330] disabled:opacity-40"
                >
                  <Download className="h-3 w-3" />
                </button>
              </div>
            </div>

            {records.length === 0 ? (
              <p className="px-3 py-3 text-[10px] text-gray-500">
                Type the client&apos;s domain above (for example kumartax.com) — the exact records appear here instantly.
              </p>
            ) : (
              <>
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-gray-50 text-[9px] font-bold uppercase tracking-wide text-gray-400">
                      <th className="w-[58px] px-3 py-1.5">Type</th>
                      <th className="w-[30%] px-2 py-1.5">Name</th>
                      <th className="px-2 py-1.5">Value</th>
                      <th className="w-[92px] px-2 py-1.5">Purpose</th>
                      <th className="w-[62px] px-2 py-1.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-orange-50">
                    {records.map((r) => {
                      const row = rowState(r);
                      const fullName =
                        r.host === '@'
                          ? storedDomain || typed
                          : r.host.includes('.')
                            ? r.host
                            : `${r.host}.${storedDomain || typed}`;
                      return (
                        <tr key={`${r.key}-${r.type}-${r.value}`}>
                          <td className="px-3 py-1.5 font-mono text-[10px] font-bold text-[#1D2B4F]">{r.type}</td>
                          <td className="px-2 py-1.5">
                            <div className="font-mono text-[10px] text-gray-700">{r.host}</div>
                            <div className="truncate font-mono text-[9px] text-gray-400" title={fullName}>
                              {fullName}
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex items-start gap-1">
                              <span className="break-all font-mono text-[10px] text-gray-700">{r.value}</span>
                              <button
                                type="button"
                                onClick={() => copyText(r.value, 'Value copied')}
                                title="Copy value"
                                className="mt-0.5 shrink-0 text-gray-400 hover:text-[#EE6330]"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-[9px] leading-tight text-gray-500">{r.purpose || '—'}</td>
                          <td className="px-2 py-1.5 text-right">
                            {row === 'valid' ? (
                              <span className="text-[9px] font-bold text-emerald-600">Valid</span>
                            ) : row === 'invalid' ? (
                              <span className="text-[9px] font-bold text-rose-500">Wrong</span>
                            ) : row === 'waiting' ? (
                              <span className="text-[9px] font-bold text-amber-600">Waiting</span>
                            ) : (
                              <span className="text-[9px] text-gray-300">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {registrar?.note || registrar?.nameservers?.length ? (
                  <div className="border-t border-orange-100/70 bg-[#FFFDF9] px-3 py-2 text-[10px] text-gray-600">
                    {registrar?.nameservers?.length ? (
                      <div className="mb-0.5">
                        Nameservers:{' '}
                        <span className="font-mono text-[9px] text-gray-500">{registrar.nameservers.join(', ')}</span>
                      </div>
                    ) : null}
                    {registrar?.note ? <div className="text-amber-800">⚠ {registrar.note}</div> : null}
                  </div>
                ) : null}

                {dns?.proxied ? (
                  <div className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-relaxed text-amber-900">
                    <b>The apex resolves to Cloudflare proxy IPs.</b> Open the A record in your DNS
                    panel and switch the orange cloud off (DNS only) — a proxied record hides the
                    hosting IP and blocks certificate issuance.
                  </div>
                ) : null}

                {mailBlocked ? (
                  <div className="border-t border-orange-100/70 px-3 py-2 text-[9px] text-gray-500">
                    This domain runs email — we never touch its nameservers. Adding records keeps the
                    school&apos;s mail working exactly as it does now.
                  </div>
                ) : canDelegate ? (
                  <div className="border-t border-orange-100/70 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setShowNs(true)}
                      className="text-[9px] font-semibold text-gray-400 underline hover:text-[#1D2B4F]"
                    >
                      Advanced: change nameservers instead of adding records
                    </button>
                  </div>
                ) : null}

                <div className="border-t border-orange-100/70 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => setShowSteps((v) => !v)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1D2B4F]"
                  >
                    <ChevronDown className={`h-3 w-3 transition ${showSteps ? '' : '-rotate-90'}`} />
                    How to add these at {registrar?.label || 'the registrar'}
                  </button>
                  {showSteps ? (
                    <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[10px] leading-relaxed text-gray-600">
                      {(dns?.steps || []).map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  ) : null}
                  {dns?.docs_url ? (
                    <a
                      href={dns.docs_url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#EE6330] hover:underline"
                    >
                      Official {registrar?.label || 'provider'} DNS guide <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Step 3 — verification */}
      <div className="rounded-xl border border-orange-100 bg-white p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StepHeader
            index={3}
            title="Verify"
            hint={
              dns?.checked_at
                ? `Checked ${new Date(dns.checked_at).toLocaleTimeString()}`
                : 'Nothing checked yet'
            }
            done={stepsDone.verify}
            active={stepsDone.records && !stepsDone.verify}
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => runVerify()}
              disabled={busy === 'verify' || !storedDomain}
              className="inline-flex items-center gap-1 rounded-md bg-[#1D2B4F] px-2.5 py-1 text-[10px] font-semibold text-white disabled:opacity-40"
            >
              {busy === 'verify' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              Check now
            </button>
            <button
              type="button"
              onClick={syncHosting}
              disabled={busy === 'sync'}
              title="Re-register every client domain with the hosting provider"
              className="inline-flex items-center gap-1 rounded-md border border-orange-200 px-2 py-1 text-[10px] font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] disabled:opacity-40"
            >
              <ShieldCheck className="h-3 w-3" /> Sync hosting
            </button>
          </div>
        </div>

        {checks.length ? (
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {checks.map((c) => (
              <div
                key={c.key}
                className={`rounded-md border px-2 py-1.5 text-[10px] ${
                  c.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                <div className="flex items-center gap-1 font-bold">
                  {c.ok ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                  {c.label || c.key}
                  <span className="ml-auto font-mono text-[9px] font-normal opacity-70">
                    {c.type} {c.host}
                  </span>
                </div>
                <div className="mt-0.5 break-all font-mono text-[9px] opacity-80">
                  {(c.found || []).length ? (c.found || []).join(', ') : 'no answer yet'}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[10px] text-gray-500">
            Press <b>Check now</b> after saving the records — each row above is validated separately.
          </p>
        )}

        {dns?.message ? (
          <div className={`rounded-md border px-2 py-1.5 text-[10px] ${TONE[tone]}`}>{dns.message}</div>
        ) : null}
        {storedDomain && ['add_records', 'propagating', 'ssl_issuing'].includes(state) ? (
          <div className="text-[9px] text-gray-400">
            Auto-checking every 30 s ({poll}/10) — you can close this tab, DNS keeps propagating.
          </div>
        ) : null}
      </div>

      {/* Step 4 — live */}
      <div className="rounded-xl border border-orange-100 bg-white p-3 space-y-2">
        <StepHeader
          index={4}
          title="Live with managed SSL"
          hint={connected ? 'The domain serves the client website.' : 'Completes automatically once DNS matches.'}
          done={stepsDone.live}
          active={stepsDone.verify && !stepsDone.live}
        />
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          <div className="rounded-md border border-gray-200 bg-gray-50 px-2 py-1.5 text-[10px]">
            <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400">SSL — apex</div>
            <div className={`font-semibold ${data?.mapping?.ssl === 'active' ? 'text-emerald-700' : 'text-gray-600'}`}>
              {data?.mapping?.ssl === 'active'
                ? 'Active (managed)'
                : data?.mapping?.ssl === 'error'
                  ? 'Error — check the mapping'
                  : connected
                    ? 'Active'
                    : 'Not issued yet'}
            </div>
          </div>
          <div className="rounded-md border border-gray-200 bg-gray-50 px-2 py-1.5 text-[10px]">
            <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400">SSL — www</div>
            <div
              className={`font-semibold ${
                data?.mapping?.www?.ready ? 'text-emerald-700' : 'text-gray-600'
              }`}
            >
              {data?.mapping?.www?.ready
                ? 'Active (managed)'
                : data?.mapping?.www
                  ? data.mapping.www.ssl === 'error'
                    ? 'Error — check the mapping'
                    : 'Issuing…'
                  : connected
                    ? 'Active'
                    : 'Not issued yet'}
            </div>
          </div>
          <div className="rounded-md border border-gray-200 bg-gray-50 px-2 py-1.5 text-[10px]">
            <div className="text-[9px] font-bold uppercase tracking-wide text-gray-400">Live URL</div>
            {liveUrl ? (
              <a href={liveUrl} target="_blank" rel="noreferrer" className="break-all font-mono font-semibold text-[#1D2B4F] hover:underline">
                {liveUrl}
              </a>
            ) : (
              <span className="text-gray-500">—</span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-500 hover:text-[#1D2B4F]"
        >
          <ChevronDown className={`h-3 w-3 transition ${showAdvanced ? '' : '-rotate-90'}`} />
          Advanced: platform subdomain
        </button>
        {showAdvanced ? (
          <div className="rounded-md border border-gray-200 bg-gray-50 px-2.5 py-2 text-[10px] text-gray-600 space-y-1">
            <div>
              This client always answers on{' '}
              <span className="font-mono">{subdomain ? `${subdomain}.${SAAS_ROOT_DOMAIN}` : '—'}</span>{' '}
              and on the website path{' '}
              <span className="font-mono">{subdomain ? siteHref(category, subdomain) : '—'}</span>.
            </div>
            {subdomainTarget ? (
              <div>
                Wildcard: <span className="font-mono">CNAME * → {subdomainTarget}</span> covers every future client.
              </div>
            ) : null}
            <div className="text-[9px] text-gray-500">
              No TXT ownership record is needed for subdomains of your own root domain.
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
