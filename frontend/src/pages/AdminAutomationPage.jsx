import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Play,
  Plug,
  RefreshCw,
  Repeat,
  Save,
  Send,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { Skeleton } from '../components/ui/Loading';

const CHANNEL_ICONS = { email: Mail, whatsapp: MessageCircle, sms: MessageSquare };
const EMPTY_FORM = { provider: '', is_enabled: false, config: {}, secret: {} };

const TABS = [
  { id: 'gateways', label: 'Gateways', icon: Plug },
  { id: 'broadcast', label: 'Broadcast & Schedule', icon: Send },
  { id: 'followups', label: 'Auto Follow-ups', icon: Repeat },
  { id: 'jobs', label: 'Scheduled Jobs', icon: CalendarClock },
];

const STATUS_STYLES = {
  sent: 'bg-emerald-50 text-emerald-700',
  scheduled: 'bg-sky-50 text-sky-700',
  sending: 'bg-amber-50 text-amber-700',
  draft: 'bg-slate-100 text-slate-600',
  cancelled: 'bg-slate-100 text-slate-500',
  failed: 'bg-rose-50 text-rose-700',
};

function formFromChannel(channel) {
  if (!channel) return EMPTY_FORM;
  return {
    provider: channel.provider || '',
    is_enabled: Boolean(channel.is_enabled),
    config: { ...(channel.config || {}) },
    secret: Object.fromEntries((channel.secrets || []).map((item) => [item.key, ''])),
  };
}

function StatusPill({ channel }) {
  const status = channel.status || 'setup';
  const map = {
    live: ['bg-emerald-50 text-emerald-700', <CheckCircle2 key="c" className="h-3 w-3" />, 'Live'],
    saved: ['bg-amber-50 text-amber-700', <AlertTriangle key="a" className="h-3 w-3" />, 'Saved · paused'],
    env: ['bg-sky-50 text-sky-700', <Mail key="m" className="h-3 w-3" />, 'From .env'],
  };
  const [cls, icon, label] = map[status] || [
    'bg-slate-100 text-slate-600',
    <Clock key="t" className="h-3 w-3" />,
    'Not set up',
  ];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${cls}`}>
      {icon} {label}
    </span>
  );
}

function fmtDate(value) {
  return value ? new Date(value).toLocaleString() : '—';
}

export default function AdminAutomationPage() {
  const [tab, setTab] = useState('gateways');

  // Gateways
  const [channels, setChannels] = useState([]);
  const [envFallback, setEnvFallback] = useState(false);
  const [channelTab, setChannelTab] = useState('email');
  const [forms, setForms] = useState({ email: EMPTY_FORM, whatsapp: EMPTY_FORM, sms: EMPTY_FORM });
  const [showSecret, setShowSecret] = useState({});
  const [saving, setSaving] = useState('');
  const [toggling, setToggling] = useState('');
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  // Broadcast
  const [audience, setAudience] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [campaignStats, setCampaignStats] = useState({});
  const [compose, setCompose] = useState({
    audience: 'clients',
    school_id: '',
    source: 'all',
    subject: '',
    body: '',
  });
  const [scheduleAt, setScheduleAt] = useState('');
  const [sendingCampaign, setSendingCampaign] = useState('');
  const [busyCampaign, setBusyCampaign] = useState('');

  // Follow-ups
  const [alerts, setAlerts] = useState([]);
  const [alertDefaults, setAlertDefaults] = useState('');
  const [alertDrafts, setAlertDrafts] = useState({});
  const [savingAlert, setSavingAlert] = useState('');

  // Jobs
  const [schedules, setSchedules] = useState([]);
  const [scheduleStats, setScheduleStats] = useState({});
  const [runningDue, setRunningDue] = useState(false);

  const [loading, setLoading] = useState(true);
  const activeChannel = useMemo(
    () => channels.find((item) => item.channel === channelTab) || null,
    [channels, channelTab],
  );
  const channelForm = forms[channelTab] || EMPTY_FORM;

  async function loadGateways(silent = false) {
    if (!silent) setLoading(true);
    try {
      const data = await apiFetch('/admin/automation/channels');
      const list = data.channels || [];
      setChannels(list);
      setEnvFallback(Boolean(data.env_fallback));
      setForms((prev) => {
        const next = { ...prev };
        list.forEach((channel) => {
          const saved = formFromChannel(channel);
          next[channel.channel] = prev[channel.channel]
            ? {
                ...saved,
                config: { ...saved.config, ...prev[channel.channel].config },
                secret: prev[channel.channel].secret || saved.secret,
                is_enabled: channel.is_enabled,
                provider: prev[channel.channel].provider || saved.provider,
              }
            : saved;
        });
        return next;
      });
    } catch (error) {
      toast.error(error?.message || 'Could not load automation settings.');
    } finally {
      setLoading(false);
    }
  }

  async function loadAudience() {
    try {
      setAudience(await apiFetch('/admin/automation/audience'));
    } catch {
      setAudience(null);
    }
  }

  async function loadCampaigns() {
    try {
      const data = await apiFetch('/admin/automation/campaigns');
      setCampaigns(data.items || []);
      setCampaignStats(data.stats || {});
    } catch {
      setCampaigns([]);
    }
  }

  async function loadAlerts() {
    try {
      const data = await apiFetch('/admin/automation/alerts');
      setAlerts(data.events || []);
      setAlertDefaults(data.default_recipients || '');
      setAlertDrafts(
        Object.fromEntries(
          (data.events || []).map((event) => [
            event.event,
            {
              is_enabled: event.is_enabled,
              to_emails: event.to_emails || '',
              subject: event.subject || '',
              body: event.body || '',
            },
          ]),
        ),
      );
    } catch {
      setAlerts([]);
    }
  }

  async function loadSchedules() {
    try {
      const data = await apiFetch('/admin/automation/schedules');
      setSchedules(data.items || []);
      setScheduleStats(data.stats || {});
    } catch {
      setSchedules([]);
    }
  }

  useEffect(() => {
    loadGateways();
    loadAudience();
    loadCampaigns();
    loadAlerts();
    loadSchedules();
  }, []);

  function setField(key, value) {
    setForms((prev) => ({
      ...prev,
      [channelTab]: { ...prev[channelTab], config: { ...prev[channelTab].config, [key]: value } },
    }));
  }

  function setSecret(key, value) {
    setForms((prev) => ({
      ...prev,
      [channelTab]: { ...prev[channelTab], secret: { ...prev[channelTab].secret, [key]: value } },
    }));
  }

  async function handleSave() {
    if (!activeChannel) return;
    setSaving(channelTab);
    try {
      const updated = await apiFetch(`/admin/automation/channels/${channelTab}`, {
        method: 'PUT',
        body: JSON.stringify({
          provider: channelForm.provider || activeChannel.provider,
          is_enabled: channelForm.is_enabled,
          config: channelForm.config,
          secret: channelForm.secret,
        }),
      });
      setChannels((prev) => prev.map((item) => (item.channel === channelTab ? updated : item)));
      setForms((prev) => ({
        ...prev,
        [channelTab]: { ...formFromChannel(updated), config: { ...prev[channelTab].config } },
      }));
      toast.success(`Credentials saved for ${activeChannel.label}.`);
    } catch (error) {
      toast.error(error?.message || 'Could not save credentials.');
    } finally {
      setSaving('');
    }
  }

  async function handleToggle(next) {
    if (!activeChannel) return;
    setToggling(channelTab);
    try {
      const updated = await apiFetch(`/admin/automation/channels/${channelTab}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ is_enabled: next }),
      });
      setChannels((prev) => prev.map((item) => (item.channel === channelTab ? updated : item)));
      setForms((prev) => ({ ...prev, [channelTab]: { ...prev[channelTab], is_enabled: next } }));
      toast.success(next ? `${activeChannel.label} enabled.` : `${activeChannel.label} paused.`);
    } catch (error) {
      toast.error(error?.message || 'Could not change the status.');
    } finally {
      setToggling('');
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await apiFetch(`/admin/automation/channels/${channelTab}/test`, {
        method: 'POST',
        body: JSON.stringify({
          to: testTo.trim(),
          host: channelForm.config.host || '',
          port: Number(channelForm.config.port) || null,
          user: channelForm.secret.user || '',
          password: channelForm.secret.password || '',
          from_email: channelForm.config.from_email || '',
          from_name: channelForm.config.from_name || '',
        }),
      });
      setTestResult({ ok: true, ...result });
      toast.success(`Test email delivered to ${result.to}`);
      loadGateways(true);
    } catch (error) {
      setTestResult({ ok: false, detail: error?.message || 'Test failed.' });
      toast.error(error?.message || 'Test email failed.');
    } finally {
      setTesting(false);
    }
  }

  function appendTag(tag) {
    setCompose((prev) => ({ ...prev, body: `${prev.body}${prev.body ? ' ' : ''}${tag}` }));
  }

  async function submitCampaign(sendNow) {
    if (!compose.subject.trim() || !compose.body.trim()) {
      toast.error('Subject and message are required.');
      return;
    }
    if (!sendNow && !scheduleAt) {
      toast.error('Pick a date and time to schedule.');
      return;
    }
    setSendingCampaign(sendNow ? 'now' : 'schedule');
    try {
      const result = await apiFetch('/admin/automation/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          audience: compose.audience,
          school_id: compose.school_id ? Number(compose.school_id) : null,
          source: compose.source,
          subject: compose.subject,
          body: compose.body,
          scheduled_at: sendNow || !scheduleAt ? null : new Date(scheduleAt).toISOString(),
          send_now: Boolean(sendNow),
        }),
      });
      if (sendNow && result.recipients !== undefined) {
        toast.success(
          result.recipients
            ? `Sent to ${result.recipients - (result.failed || 0)} of ${result.recipients}${
                result.test_mode ? ' · test mode (SMTP not configured)' : ''
              }`
            : 'No matching recipients.',
        );
      } else {
        toast.success('Campaign scheduled.');
      }
      setCompose((prev) => ({ ...prev, subject: '', body: '' }));
      setScheduleAt('');
      loadCampaigns();
    } catch (error) {
      toast.error(error?.message || 'Could not create the campaign.');
    } finally {
      setSendingCampaign('');
    }
  }

  async function campaignAction(id, action) {
    setBusyCampaign(`${id}:${action}`);
    try {
      await apiFetch(`/admin/automation/campaigns/${id}/${action}`, { method: 'POST' });
      toast.success(action === 'send' ? 'Campaign sent.' : 'Campaign cancelled.');
      loadCampaigns();
    } catch (error) {
      toast.error(error?.message || 'Action failed.');
    } finally {
      setBusyCampaign('');
    }
  }

  function setAlertField(event, key, value) {
    setAlertDrafts((prev) => ({ ...prev, [event]: { ...(prev[event] || {}), [key]: value } }));
  }

  async function saveAlert(event) {
    setSavingAlert(event);
    try {
      const draft = alertDrafts[event] || {};
      await apiFetch('/admin/automation/alerts', {
        method: 'PUT',
        body: JSON.stringify({
          event,
          is_enabled: Boolean(draft.is_enabled),
          to_emails: draft.to_emails || '',
          subject: draft.subject || '',
          body: draft.body || '',
        }),
      });
      toast.success('Follow-up trigger saved.');
    } catch (error) {
      toast.error(error?.message || 'Could not save the trigger.');
    } finally {
      setSavingAlert('');
    }
  }

  async function runDueNow() {
    setRunningDue(true);
    try {
      const res = await apiFetch('/admin/automation/run-due', { method: 'POST' });
      const fired =
        (res.fee_schedules || []).length + (res.lead_steps || []).length + (res.campaigns || []).length;
      toast.success(fired ? `${fired} job${fired === 1 ? '' : 's'} executed` : 'Nothing due right now.');
      loadSchedules();
      loadCampaigns();
    } catch (error) {
      toast.error(error?.message || 'Could not run the automation tick.');
    } finally {
      setRunningDue(false);
    }
  }

  const emailReady =
    activeChannel?.channel === 'email' &&
    (activeChannel.configured ||
      envFallback ||
      Boolean(channelForm.config.host && channelForm.config.port && channelForm.secret.user && channelForm.secret.password));

  const audienceOptions = audience?.audiences || [
    { id: 'clients', label: 'Client owners', count: 0 },
    { id: 'customers', label: 'Client customers', count: 0 },
    { id: 'platform', label: 'Platform team', count: 0 },
  ];
  const customerSources = audience?.customer_sources || [];
  const estimatedRecipients =
    compose.audience === 'customers'
      ? customerSources.find((item) => item.id === compose.source)?.count ?? 0
      : audienceOptions.find((item) => item.id === compose.audience)?.count ?? 0;

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Sticky console header with the connected sub-navigation */}
      <div className="sticky top-0 z-20 -mx-6 px-6 pt-1 pb-3 bg-[#FFFDF9]/95 backdrop-blur border-b border-orange-100">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#1D2B4F]">Automation</h1>
            <p className="text-[11px] text-gray-500">Mail clients, their customers and data-receipt follow-ups</p>
          </div>
          <button
            type="button"
            onClick={() => {
              loadGateways(true);
              loadAudience();
              loadCampaigns();
              loadAlerts();
              loadSchedules();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5 rounded-2xl border border-orange-100 bg-white p-1.5 shadow-sm">
          {TABS.map((item) => {
            const Icon = item.icon;
            const isActive = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  isActive
                    ? 'bg-gradient-to-r from-[#F59E0B] to-[#EE6330] text-white shadow-sm'
                    : 'text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
                {item.id === 'broadcast' && campaignStats.scheduled ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                      isActive ? 'bg-white/25 text-white' : 'bg-sky-100 text-sky-700'
                    }`}
                  >
                    {campaignStats.scheduled}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 space-y-5">
        {/* ── Gateways ───────────────────────────────────────────────── */}
        {tab === 'gateways' && (
          <>
            <div className="flex flex-wrap gap-2 bg-white border border-orange-100 rounded-2xl p-2 shadow-sm">
              {['email', 'whatsapp', 'sms'].map((key) => {
                const Icon = CHANNEL_ICONS[key];
                const item = channels.find((channel) => channel.channel === key);
                const isActive = channelTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setChannelTab(key)}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition ${
                      isActive
                        ? 'bg-[#1D2B4F] text-white shadow-sm'
                        : 'text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item?.label || key}
                  </button>
                );
              })}
            </div>

            {loading && !activeChannel && (
              <div className="space-y-3">
                <Skeleton className="h-36 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            )}

            {activeChannel && (
              <>
                <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-[#1D2B4F]">{activeChannel.label}</h2>
                      <StatusPill channel={activeChannel} />
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1D2B4F]">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#EE6330]"
                        checked={Boolean(channelForm.is_enabled)}
                        disabled={toggling === channelTab || !activeChannel.has_secret}
                        onChange={(event) => handleToggle(event.target.checked)}
                      />
                      {channelForm.is_enabled ? 'Enabled' : 'Disabled'}
                    </label>
                  </div>

                  {!activeChannel.available && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-800">
                      <b>{activeChannel.label}</b> is coming soon — credentials can be stored now.
                    </div>
                  )}

                  {activeChannel.channel === 'email' && envFallback && !activeChannel.has_secret && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                      Sending through the server <code className="font-mono">.env</code> SMTP block.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="text-xs font-semibold text-slate-600">
                      Provider
                      <select
                        value={channelForm.provider || activeChannel.provider}
                        onChange={(event) =>
                          setForms((prev) => ({
                            ...prev,
                            [channelTab]: { ...prev[channelTab], provider: event.target.value },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                      >
                        {(activeChannel.providers || []).map((provider) => (
                          <option key={provider.id} value={provider.id}>
                            {provider.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    {(activeChannel.fields || []).map((field) => (
                      <label key={field.key} className="text-xs font-semibold text-slate-600">
                        {field.label}
                        {field.required && <span className="text-[#EE6330]"> *</span>}
                        {field.type === 'select' ? (
                          <select
                            value={channelForm.config[field.key] || (field.options || [])[0]}
                            onChange={(event) => setField(field.key, event.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                          >
                            {(field.options || []).map((option) => (
                              <option key={option} value={option}>
                                {option === 'starttls' ? 'STARTTLS (587)' : option === 'ssl' ? 'SSL (465)' : option}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={field.type === 'number' ? 'number' : 'text'}
                            value={channelForm.config[field.key] ?? ''}
                            placeholder={field.placeholder || ''}
                            onChange={(event) => setField(field.key, event.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                          />
                        )}
                      </label>
                    ))}

                    {(activeChannel.secrets || []).map((item) => (
                      <label key={item.key} className="text-xs font-semibold text-slate-600">
                        {item.label}
                        {item.required && <span className="text-[#EE6330]"> *</span>}
                        <div className="relative mt-1">
                          <input
                            type={showSecret[`${channelTab}:${item.key}`] ? 'text' : 'password'}
                            value={channelForm.secret[item.key] || ''}
                            placeholder={item.set ? `Saved ${item.hint}` : item.placeholder || 'Not set'}
                            onChange={(event) => setSecret(item.key, event.target.value)}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 pr-10 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowSecret((prev) => ({
                                ...prev,
                                [`${channelTab}:${item.key}`]: !prev[`${channelTab}:${item.key}`],
                              }))
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#EE6330]"
                            aria-label="Toggle visibility"
                          >
                            {showSecret[`${channelTab}:${item.key}`] ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </label>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving === channelTab}
                      className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
                    >
                      {saving === channelTab ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      Save credentials
                    </button>
                    {activeChannel.updated_at && (
                      <span className="text-[11px] text-slate-400">
                        Updated {fmtDate(activeChannel.updated_at)}
                        {activeChannel.updated_by ? ` by ${activeChannel.updated_by}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                {activeChannel.channel === 'email' && (
                  <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-3">
                    <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
                      <Send className="w-4 h-4 text-[#EE6330]" /> Test delivery
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="email"
                        value={testTo}
                        onChange={(event) => setTestTo(event.target.value)}
                        placeholder="you@eduvault.in"
                        className="flex-1 min-w-[240px] rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#EE6330]"
                      />
                      <button
                        type="button"
                        onClick={handleTest}
                        disabled={testing || !emailReady}
                        className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-[#FFFDF9] px-4 py-2 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] disabled:opacity-60"
                      >
                        {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        Send test
                      </button>
                    </div>
                    {!emailReady && (
                      <p className="text-[11px] text-amber-700">Add SMTP host, login and password to enable testing.</p>
                    )}
                    {testResult && (
                      <div
                        className={`rounded-xl px-4 py-3 text-xs ${
                          testResult.ok
                            ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        {testResult.ok ? (
                          <span>
                            Delivered to <b>{testResult.to}</b> via {testResult.host}:{testResult.port} in{' '}
                            {testResult.latency_ms}ms.
                          </span>
                        ) : (
                          <span>{testResult.detail}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ── Broadcast & Schedule ───────────────────────────────────── */}
        {tab === 'broadcast' && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
                  <Sparkles className="w-4 h-4 text-[#EE6330]" /> Compose
                </div>

                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">Audience</p>
                  <div className="flex flex-wrap gap-1.5">
                    {audienceOptions.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setCompose((prev) => ({ ...prev, audience: option.id }))}
                        className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                          compose.audience === option.id
                            ? 'border-[#EE6330] bg-[#FFF7ED] text-[#EE6330]'
                            : 'border-slate-200 text-slate-600 hover:border-[#EE6330]'
                        }`}
                      >
                        {option.label}
                        <span className="ml-1.5 text-[10px] text-slate-400">{option.count}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {compose.audience === 'customers' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="text-xs font-semibold text-slate-600">
                      Customer list
                      <select
                        value={compose.source}
                        onChange={(event) => setCompose((prev) => ({ ...prev, source: event.target.value }))}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                      >
                        {customerSources.map((source) => (
                          <option key={source.id} value={source.id}>
                            {source.label} · {source.count}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {compose.audience !== 'platform' && (
                  <label className="block text-xs font-semibold text-slate-600">
                    Client scope
                    <select
                      value={compose.school_id}
                      onChange={(event) => setCompose((prev) => ({ ...prev, school_id: event.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                    >
                      <option value="">All clients</option>
                      {(audience?.clients || []).map((client) => (
                        <option key={client.school_id} value={client.school_id}>
                          {client.school_name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block text-xs font-semibold text-slate-600">
                  Subject
                  <input
                    value={compose.subject}
                    onChange={(event) => setCompose((prev) => ({ ...prev, subject: event.target.value }))}
                    placeholder="e.g. Your monthly performance summary"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-600">
                  Message
                  <textarea
                    rows={7}
                    value={compose.body}
                    onChange={(event) => setCompose((prev) => ({ ...prev, body: event.target.value }))}
                    placeholder={'Hi {name},\n\nHere is a quick update from the team.\n\n— {brand}'}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Merge tags</span>
                  {(audience?.merge_tags || ['{name}', '{brand}', '{email}', '{school}']).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => appendTag(tag)}
                      className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 hover:bg-[#FFF7ED] hover:text-[#EE6330]"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-end gap-2 border-t border-gray-100 pt-3">
                  <label className="text-xs font-semibold text-slate-600">
                    Schedule
                    <input
                      type="datetime-local"
                      value={scheduleAt}
                      onChange={(event) => setScheduleAt(event.target.value)}
                      className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => submitCampaign(false)}
                    disabled={Boolean(sendingCampaign)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-[#FFFDF9] px-4 py-2 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] disabled:opacity-60"
                  >
                    {sendingCampaign === 'schedule' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CalendarClock className="w-3.5 h-3.5" />
                    )}
                    Schedule
                  </button>
                  <button
                    type="button"
                    onClick={() => submitCampaign(true)}
                    disabled={Boolean(sendingCampaign)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
                  >
                    {sendingCampaign === 'now' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Send now
                  </button>
                  <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Users className="w-3.5 h-3.5" /> {estimatedRecipients} recipient
                    {estimatedRecipients === 1 ? '' : 's'}
                  </span>
                </div>
              </div>

              <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Delivery</p>
                <div className="text-2xl font-bold text-[#1D2B4F]">{campaignStats.delivered || 0}</div>
                <p className="text-[11px] text-slate-500">messages delivered</p>
                <div className="space-y-1.5 pt-2 text-[11px]">
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="text-slate-600">Sent</span>
                    <b className="text-emerald-700">{campaignStats.sent || 0}</b>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="text-slate-600">Scheduled</span>
                    <b className="text-sky-700">{campaignStats.scheduled || 0}</b>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="text-slate-600">SMTP</span>
                    <b className={audience?.email_ready ? 'text-emerald-700' : 'text-amber-700'}>
                      {audience?.email_ready ? 'Live' : 'Test mode'}
                    </b>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#1D2B4F]">Campaigns</h2>
                <span className="text-[11px] text-slate-400">{campaigns.length}</span>
              </div>
              {campaigns.length === 0 ? (
                <p className="text-xs text-slate-500">No campaign yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-100 text-[10px] uppercase tracking-wider text-gray-400">
                        <th className="py-2 pr-3 font-bold">Subject</th>
                        <th className="py-2 px-3 font-bold">Audience</th>
                        <th className="py-2 px-3 font-bold">Status</th>
                        <th className="py-2 px-3 font-bold">Sent / Total</th>
                        <th className="py-2 px-3 font-bold">When</th>
                        <th className="py-2 pl-3 font-bold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {campaigns.map((row) => (
                        <tr key={row.id}>
                          <td className="max-w-[220px] truncate py-2 pr-3 font-semibold text-[#1D2B4F]">
                            {row.subject || row.name}
                          </td>
                          <td className="px-3 py-2 capitalize text-gray-600">{row.audience}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                STATUS_STYLES[row.status] || STATUS_STYLES.draft
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-gray-600">
                            {row.delivered}/{row.recipients}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-gray-500">
                            {fmtDate(row.sent_at || row.scheduled_at)}
                          </td>
                          <td className="py-2 pl-3 text-right">
                            {row.status !== 'sent' && row.status !== 'cancelled' ? (
                              <div className="inline-flex gap-1">
                                <button
                                  type="button"
                                  onClick={() => campaignAction(row.id, 'send')}
                                  disabled={busyCampaign === `${row.id}:send`}
                                  className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  {busyCampaign === `${row.id}:send` ? '…' : 'Send now'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => campaignAction(row.id, 'cancel')}
                                  disabled={busyCampaign === `${row.id}:cancel`}
                                  className="rounded-full border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-500 hover:bg-slate-50 disabled:opacity-50"
                                  aria-label="Cancel campaign"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* ── Auto Follow-ups ────────────────────────────────────────── */}
        {tab === 'followups' && (
          <>
            <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-600">
                Every enquiry, admission form and demo request already gets an instant auto-reply plus a 48-hour and
                7-day drip. The triggers below alert you the moment that data lands.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {alerts.map((event) => {
                const draft = alertDrafts[event.event] || {};
                return (
                  <div key={event.event} className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#1D2B4F]">{event.label}</h3>
                        <p className="text-[11px] text-slate-500">Trigger: data received</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAlertField(event.event, 'is_enabled', !draft.is_enabled)}
                        className={`relative h-5 w-9 rounded-full transition ${
                          draft.is_enabled ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                        aria-label={`Toggle ${event.label}`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${
                            draft.is_enabled ? 'left-4.5' : 'left-0.5'
                          }`}
                          style={{ left: draft.is_enabled ? 18 : 2 }}
                        />
                      </button>
                    </div>

                    <label className="block text-[11px] font-semibold text-slate-600">
                      Alert recipients
                      <input
                        value={draft.to_emails ?? ''}
                        onChange={(change) => setAlertField(event.event, 'to_emails', change.target.value)}
                        placeholder={alertDefaults || 'platform admins'}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                      />
                    </label>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Subject
                      <input
                        value={draft.subject ?? ''}
                        onChange={(change) => setAlertField(event.event, 'subject', change.target.value)}
                        placeholder="New {event} — {brand}"
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                      />
                    </label>
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Message
                      <textarea
                        rows={3}
                        value={draft.body ?? ''}
                        onChange={(change) => setAlertField(event.event, 'body', change.target.value)}
                        placeholder={'New lead from {brand}\n{name} · {phone}\n\n{summary}'}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-normal text-[#1D2B4F] outline-none focus:border-[#EE6330]"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => saveAlert(event.event)}
                      disabled={savingAlert === event.event}
                      className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EE6330] px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm disabled:opacity-60"
                    >
                      {savingAlert === event.event ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Save className="w-3 h-3" />
                      )}
                      Save trigger
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* ── Scheduled Jobs ─────────────────────────────────────────── */}
        {tab === 'jobs' && (
          <div className="bg-white border border-orange-100 rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[#1D2B4F]">
                <CalendarClock className="w-4 h-4 text-[#EE6330]" /> Tenant schedules & drips
              </h2>
              <button
                type="button"
                onClick={runDueNow}
                disabled={runningDue}
                className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-[#FFFDF9] px-4 py-2 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED] hover:text-[#EE6330] disabled:opacity-60"
              >
                {runningDue ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                Run due now
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
              <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-700">
                {scheduleStats.total ?? 0} schedules
              </span>
              <span className="rounded-full bg-emerald-100 px-2 py-1 text-emerald-700">
                {scheduleStats.active ?? 0} active
              </span>
              <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800">
                {scheduleStats.never_run ?? 0} never fired
              </span>
            </div>

            {!schedules || schedules.length === 0 ? (
              <p className="text-xs text-slate-500">No client schedule yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-100 text-[10px] uppercase tracking-wider text-gray-400">
                      <th className="py-2 pr-3 font-bold">Client</th>
                      <th className="py-2 px-3 font-bold">Schedule</th>
                      <th className="py-2 px-3 font-bold">Repeat</th>
                      <th className="py-2 px-3 font-bold">Last run</th>
                      <th className="py-2 pl-3 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {schedules.slice(0, 12).map((row) => (
                      <tr key={row.id}>
                        <td className="max-w-[190px] truncate py-2 pr-3 font-semibold text-[#1D2B4F]">
                          {row.school_name}
                        </td>
                        <td className="max-w-[190px] truncate px-3 py-2 text-gray-600">{row.name}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-gray-600">
                          {row.repeat_mode} · {row.send_time}
                          {row.run_date ? ` · ${row.run_date}` : ''}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-gray-500">{fmtDate(row.last_run_at)}</td>
                        <td className="py-2 pl-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              !row.is_active
                                ? 'bg-slate-100 text-slate-600'
                                : (row.last_status || '').includes('error')
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {row.is_active ? row.last_status || 'scheduled' : 'paused'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
