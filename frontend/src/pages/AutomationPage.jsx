import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Loader2,
  Mail,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Send,
  Settings2,
  SkipForward,
  Trash2,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

const CHANNEL_META = {
  email: { label: 'Email', icon: Mail, dot: 'bg-sky-500', tone: 'text-sky-700 bg-sky-50 border-sky-200' },
  whatsapp: {
    label: 'WhatsApp',
    icon: MessageCircle,
    dot: 'bg-emerald-500',
    tone: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  },
  sms: { label: 'SMS', icon: Send, dot: 'bg-violet-500', tone: 'text-violet-700 bg-violet-50 border-violet-200' },
};

const REPEAT_LABEL = { once: 'Once', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };

const inr = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

const prettyDate = (iso) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

const todayStr = () => new Date().toISOString().slice(0, 10);

export default function AutomationPage() {
  const { school } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('semi');

  const [className, setClassName] = useState('ALL');
  const [includeAll, setIncludeAll] = useState(false);
  const [template, setTemplate] = useState('');
  const [showTemplate, setShowTemplate] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [logging, setLogging] = useState(false);

  // semi-auto queue
  const [channel, setChannel] = useState('whatsapp');
  const [done, setDone] = useState([]);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  // auto email
  const [emailChannels, setEmailChannels] = useState({ email: true, whatsapp: false, sms: false });

  // schedules
  const [scheduleForm, setScheduleForm] = useState({
    name: 'Monthly Fee Reminder',
    audience_class: 'ALL',
    send_time: '09:00',
    repeat_mode: 'once',
    run_date: '',
    channels: { email: true, whatsapp: true, sms: true },
    is_active: true,
  });
  const [savingSchedule, setSavingSchedule] = useState(false);

  const queueKey = `eduvault_semi_${school?.id || 'x'}_${todayStr()}_${channel}`;

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch('/automation/fee-reminders');
      setData(res);
      setTemplate((prev) => prev || res.settings?.template || '');
    } catch (err) {
      toast.error(err.message || 'Failed to load automation');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    try {
      setDone(JSON.parse(localStorage.getItem(queueKey) || '[]'));
    } catch {
      setDone([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueKey]);

  useEffect(() => {
    localStorage.setItem(queueKey, JSON.stringify(done));
  }, [done, queueKey]);

  const classes = useMemo(() => {
    const fromApi = (data?.classes || []).map((c) => c.class_name);
    if (fromApi.length) return fromApi;
    return Array.from(new Set((data?.due_students || []).map((s) => s.class_name))).sort();
  }, [data]);

  const classCounts = useMemo(() => {
    const map = {};
    (data?.classes || []).forEach((c) => {
      map[c.class_name] = c.students;
    });
    return map;
  }, [data]);

  const stats = data?.stats || {};
  const providers = data?.providers || {};

  const queue = useMemo(() => {
    let items = preview?.items || [];
    if (className !== 'ALL') items = items.filter((i) => i.class_name === className);
    return items.filter((i) => (channel === 'email' ? Boolean(i.email) : Boolean(i.phone)));
  }, [preview, className, channel]);

  const groupedQueue = useMemo(() => {
    const groups = [];
    queue.forEach((i) => {
      const last = groups[groups.length - 1];
      if (last && last.class_name === i.class_name) last.items.push(i);
      else groups.push({ class_name: i.class_name, items: [i] });
    });
    return groups;
  }, [queue]);

  const doneSet = new Set(done);
  const pending = queue.filter((i) => !doneSet.has(i.student_id));
  const current = pending[0] || null;
  const doneInQueue = queue.filter((i) => doneSet.has(i.student_id)).length;
  const progressPct = queue.length ? Math.round((doneInQueue / queue.length) * 100) : 0;

  async function buildQueue() {
    setPreviewing(true);
    try {
      const res = await apiFetch('/automation/fee-reminders/preview', {
        method: 'POST',
        body: JSON.stringify({ class_name: className, template, include_all: includeAll }),
      });
      setPreview(res);
      const alreadySent = (res.items || [])
        .filter((i) => (channel === 'email' ? i.email_sent : i.wa_sent))
        .map((i) => i.student_id);
      setDone(alreadySent);
    } catch (err) {
      toast.error(err.message || 'Could not build queue');
    } finally {
      setPreviewing(false);
    }
  }

  async function copyText(key, text) {
    try {
      await navigator.clipboard.writeText(text || '');
      setCopiedKey(key);
      toast.success('Copied');
      setTimeout(() => setCopiedKey(''), 1500);
    } catch {
      toast.error('Copy failed');
    }
  }

  async function markSent(ids, ch = channel) {
    if (!ids.length) return;
    setLogging(true);
    try {
      await apiFetch('/automation/fee-reminders/log-manual', {
        method: 'POST',
        body: JSON.stringify({ student_ids: ids, channel: ch, template }),
      });
      setDone((prev) => Array.from(new Set([...prev, ...ids])));
    } catch (err) {
      toast.error(err.message || 'Could not update log');
    } finally {
      setLogging(false);
    }
  }

  function openAndNext() {
    if (!current) return;
    const url = channel === 'email' ? current.mailto_url : current.whatsapp_url;
    if (url) window.open(url, '_blank');
    markSent([current.student_id]);
  }

  function skipCurrent() {
    if (!current) return;
    setDone((prev) => [...prev, current.student_id]);
  }

  function resetQueue() {
    setDone([]);
    toast.success('Queue reset');
  }

  const scopedItems = useMemo(() => {
    let items = preview?.items || [];
    if (className !== 'ALL') items = items.filter((i) => i.class_name === className);
    return items;
  }, [preview, className]);

  function copyAll(mode = channel) {
    if (!preview) return;
    const text =
      mode === 'email'
        ? `${preview.subject}\n\n${scopedItems[0]?.message || ''}`
        : scopedItems
            .filter((i) => i.phone)
            .map((i) => `${i.student_name} (${i.phone})\n${i.message}`)
            .join('\n\n');
    copyText('all', text);
  }

  async function handleAutoEmail() {
    const channels = Object.keys(emailChannels).filter((k) => emailChannels[k]);
    if (!channels.length) {
      toast.error('Pick at least one channel');
      return;
    }
    setSending(true);
    setResult(null);
    try {
      const res = await apiFetch('/automation/fee-reminders/send', {
        method: 'POST',
        body: JSON.stringify({ class_name: className, channels, template }),
      });
      setResult(res);
      toast.success(`${res.counts.sent} sent live · ${res.counts.queued} queued`);
      load();
    } catch (err) {
      toast.error(err.message || 'Send failed');
    } finally {
      setSending(false);
    }
  }

  async function createSchedule() {
    setSavingSchedule(true);
    try {
      await apiFetch('/automation/schedules', {
        method: 'POST',
        body: JSON.stringify({
          ...scheduleForm,
          channels: Object.keys(scheduleForm.channels).filter((k) => scheduleForm.channels[k]),
        }),
      });
      toast.success('Schedule saved');
      load();
    } catch (err) {
      toast.error(err.message || 'Could not save schedule');
    } finally {
      setSavingSchedule(false);
    }
  }

  async function runSchedule(item) {
    try {
      const res = await apiFetch(`/automation/schedules/${item.id}/run`, { method: 'POST' });
      toast.success(`Ran “${item.name}” · ${res.students} students`);
      load();
    } catch (err) {
      toast.error(err.message || 'Run failed');
    }
  }

  async function toggleSchedule(item) {
    try {
      await apiFetch(`/automation/schedules/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...item, is_active: !item.is_active }),
      });
      load();
    } catch (err) {
      toast.error(err.message || 'Update failed');
    }
  }

  async function removeSchedule(item) {
    try {
      await apiFetch(`/automation/schedules/${item.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    }
  }

  const tabs = [
    { id: 'semi', label: 'Semi-Auto', icon: Rocket },
    { id: 'copy', label: 'Copy & Send', icon: Copy },
    { id: 'auto', label: 'Auto Email', icon: Zap },
    { id: 'scheduled', label: 'Scheduled', icon: CalendarClock },
  ];

  return (
    <div className="p-5 sm:p-6 max-w-[1180px] mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Fee Reminder Automation</h1>
          <p className="text-xs text-slate-500 mt-0.5">Free workspace · Email + WhatsApp reminders</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" /> Free Plan
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
            <Crown className="w-3 h-3" /> Pro · Coming Soon
          </span>
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Pending students', value: stats.due_students ?? 0, icon: Clock },
          { label: 'Pending amount', value: inr(stats.due_amount), icon: Zap },
          { label: 'Sent today', value: stats.sent_today ?? 0, icon: CheckCircle2 },
          { label: 'Schedules', value: stats.active_schedules ?? 0, icon: CalendarClock },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="bg-white rounded-xl border border-slate-200 px-4 py-3">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              <Icon className="w-3.5 h-3.5" /> {label}
            </div>
            <div className="text-lg font-bold text-slate-900 mt-1 tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      {/* Channel line */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        {['email', 'whatsapp', 'sms'].map((key, i) => {
          const meta = CHANNEL_META[key];
          const Icon = meta.icon;
          const ready = providers[key]?.ready;
          return (
            <React.Fragment key={key}>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-semibold ${meta.tone}`}
              >
                <Icon className="w-3.5 h-3.5" />
                {meta.label}
                <span className={`w-1.5 h-1.5 rounded-full ${ready ? 'bg-emerald-500' : 'bg-slate-300'}`} />
              </span>
              {i < 2 && <ChevronRight className="w-3.5 h-3.5 text-slate-300" />}
            </React.Fragment>
          );
        })}
        <span className="ml-auto text-slate-400">Priority order</span>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
              tab === id
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
        <span className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 mb-1.5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-400">
          <Crown className="w-3 h-3" /> API Automation · Coming Soon
        </span>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading…
        </div>
      ) : (
        <>
          {/* ── SEMI-AUTO ─────────────────────────────────────────────── */}
          {tab === 'semi' && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
                <div>
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Class</label>
                  <select
                    value={className}
                    onChange={(e) => {
                      setClassName(e.target.value);
                      setDone([]);
                    }}
                    className="block mt-1 h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white min-w-[140px]"
                  >
                    <option value="ALL">All classes ({stats.total_students ?? 0})</option>
                    {classes.map((c) => (
                      <option key={c} value={c}>
                        {c} ({classCounts[c] ?? 0})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Audience</label>
                  <div className="mt-1 inline-flex rounded-lg border border-slate-200 p-0.5">
                    {[
                      { key: false, label: 'Due only' },
                      { key: true, label: 'All students' },
                    ].map((opt) => (
                      <button
                        key={String(opt.key)}
                        type="button"
                        onClick={() => {
                          setIncludeAll(opt.key);
                          setDone([]);
                        }}
                        className={`px-2.5 h-7 rounded-md text-[11px] font-semibold ${
                          includeAll === opt.key ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Channel</label>
                  <div className="mt-1 inline-flex rounded-lg border border-slate-200 p-0.5">
                    {['whatsapp', 'email'].map((c) => {
                      const Icon = CHANNEL_META[c].icon;
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setChannel(c);
                            setDone([]);
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 h-7 rounded-md text-[11px] font-semibold ${
                            channel === c ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          <Icon className="w-3 h-3" /> {CHANNEL_META[c].label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setShowTemplate((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <Settings2 className="w-3.5 h-3.5" /> Message
                  </button>
                  <button
                    type="button"
                    onClick={buildQueue}
                    disabled={previewing}
                    className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 disabled:opacity-50"
                  >
                    {previewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    {preview ? 'Refresh queue' : 'Build queue'}
                  </button>
                </div>
              </div>

              {preview && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(preview.classes || []).map((c) => {
                    const active = className === c.class_name;
                    return (
                      <button
                        key={c.class_name}
                        type="button"
                        onClick={() => {
                          setClassName(active ? 'ALL' : c.class_name);
                          setDone([]);
                        }}
                        className={`px-2.5 py-1 rounded-full border text-[10px] font-semibold ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {c.class_name} · {c.students}
                      </button>
                    );
                  })}
                  {className !== 'ALL' && (
                    <span className="text-[10px] text-slate-400">
                      {preview.count} in batch
                    </span>
                  )}
                  <span className="ml-auto text-[10px] text-slate-400">
                    {scopedItems.filter((i) => i.phone).length} on WhatsApp ·{' '}
                    {scopedItems.filter((i) => i.email).length} with email
                  </span>
                </div>
              )}

              {showTemplate && (
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <textarea
                    rows={4}
                    value={template}
                    onChange={(e) => setTemplate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                  />
                  <div className="text-[10px] text-slate-400 mt-1">
                    {'{student_name}'} {'{class_name}'} {'{balance}'} {'{due_date}'} {'{school_name}'}
                  </div>
                </div>
              )}

              {!preview ? (
                <div className="bg-white rounded-xl border border-dashed border-slate-300 py-14 text-center">
                  <Rocket className="w-6 h-6 text-slate-300 mx-auto" />
                  <div className="text-xs text-slate-500 mt-2">
                    Build queue to start guided WhatsApp / Email sending.
                  </div>
                </div>
              ) : queue.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200 py-14 text-center text-xs text-slate-500">
                  No pending students with {CHANNEL_META[channel].label} contact.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:items-start">
                  <div className="lg:col-span-7 space-y-3">
                    <div className="bg-white rounded-xl border border-slate-200 p-5">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-[11px] font-semibold text-slate-500">
                          {doneInQueue} of {queue.length} done
                        </span>
                        <span className="text-[11px] font-bold text-emerald-700 tabular-nums">{progressPct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-4">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      {current ? (
                        <>
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="text-sm font-bold text-slate-900">{current.student_name}</div>
                              <div className="text-[11px] text-slate-500">
                                {current.class_name}
                                {current.section !== 'ALL' ? `-${current.section}` : ''} ·{' '}
                                {channel === 'email' ? current.email : current.phone}
                              </div>
                            </div>
                            <div className="text-sm font-bold text-rose-600 tabular-nums">
                              {current.balance > 0 ? inr(current.balance) : 'No dues'}
                            </div>
                          </div>

                          <p className="mt-3 text-[11px] leading-relaxed text-slate-600 bg-slate-50 rounded-lg px-3 py-2.5 max-h-32 overflow-y-auto">
                            {current.message}
                          </p>

                          <div className="mt-4 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={openAndNext}
                              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white ${
                                channel === 'email'
                                  ? 'bg-sky-600 hover:bg-sky-700'
                                  : 'bg-emerald-600 hover:bg-emerald-700'
                              }`}
                            >
                              {channel === 'email' ? (
                                <Mail className="w-3.5 h-3.5" />
                              ) : (
                                <MessageCircle className="w-3.5 h-3.5" />
                              )}
                              Open {CHANNEL_META[channel].label} &amp; Next
                            </button>
                            <button
                              type="button"
                              onClick={() => copyText('cur', current.message)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              {copiedKey === 'cur' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              Copy
                            </button>
                            <button
                              type="button"
                              disabled={logging}
                              onClick={() => markSent([current.student_id])}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Mark sent
                            </button>
                            <button
                              type="button"
                              onClick={skipCurrent}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:bg-slate-50"
                            >
                              <SkipForward className="w-3.5 h-3.5" /> Skip
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="py-6 text-center">
                          <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
                          <div className="text-sm font-bold text-slate-900 mt-2">Queue complete</div>
                          <div className="text-[11px] text-slate-500">All reminders sent for this batch.</div>
                          <button
                            type="button"
                            onClick={buildQueue}
                            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold"
                          >
                            <RefreshCw className="w-3 h-3" /> New batch
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-900">Queue</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => copyAll()}
                          className="text-[10px] font-bold px-2 py-1 rounded-md border border-slate-200 text-slate-600"
                        >
                          Copy all
                        </button>
                        <button
                          type="button"
                          onClick={() => markSent(pending.map((i) => i.student_id))}
                          disabled={!pending.length || logging}
                          className="text-[10px] font-bold px-2 py-1 rounded-md text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
                        >
                          Mark all
                        </button>
                        <button
                          type="button"
                          onClick={resetQueue}
                          className="text-[10px] font-bold px-2 py-1 rounded-md text-slate-400 hover:bg-slate-50"
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                    <div className="max-h-[360px] overflow-y-auto">
                      {groupedQueue.map((group) => (
                        <div key={group.class_name}>
                          <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-1 bg-slate-50 border-y border-slate-100">
                            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                              {group.class_name}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-400">
                              {group.items.length} {group.items.length === 1 ? 'student' : 'students'}
                            </span>
                          </div>
                          {group.items.map((i) => {
                            const isDone = doneSet.has(i.student_id);
                            return (
                              <div
                                key={i.student_id}
                                className={`flex items-center gap-2 px-4 py-2 border-b border-slate-50 ${
                                  isDone ? 'opacity-50' : ''
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    isDone
                                      ? 'bg-emerald-500'
                                      : i.student_id === current?.student_id
                                        ? 'bg-brand-500'
                                        : 'bg-slate-200'
                                  }`}
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="text-[11px] font-semibold text-slate-800 truncate">
                                    {i.student_name}
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {i.section !== 'ALL' ? `${i.section} · ` : ''}
                                    {channel === 'email' ? i.email : i.phone}
                                  </div>
                                </div>
                                <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                                  {i.balance > 0 ? inr(i.balance) : 'No dues'}
                                </span>
                                {(channel === 'email' ? i.email_sent : i.wa_sent) && !isDone && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[9px] font-bold">
                                    Sent
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── COPY & SEND ───────────────────────────────────────────── */}
          {tab === 'copy' && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-2">
                <select
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  className="h-8 px-2.5 text-xs border border-slate-200 rounded-lg bg-white min-w-[140px]"
                >
                  <option value="ALL">All classes ({stats.total_students ?? 0})</option>
                  {classes.map((c) => (
                    <option key={c} value={c}>
                      {c} ({classCounts[c] ?? 0})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setIncludeAll((v) => !v)}
                  className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold ${
                    includeAll
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {includeAll ? 'All students' : 'Due only'}
                </button>
                <button
                  type="button"
                  disabled={previewing}
                  onClick={buildQueue}
                  className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-slate-900 text-white text-xs font-bold disabled:opacity-50"
                >
                  {previewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Generate
                </button>
                <span className="ml-auto text-[10px] text-slate-400">
                  {preview
                    ? `${preview.items.filter((i) => (className === 'ALL' ? true : i.class_name === className)).length} messages · No API required`
                    : 'No API required'}
                </span>
              </div>

              {!preview ? (
                <div className="bg-white rounded-xl border border-dashed border-slate-300 py-14 text-center text-xs text-slate-500">
                  Generate messages to copy.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-white rounded-xl border border-slate-200 p-4">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                      </div>
                      <button
                        type="button"
                        onClick={() => copyAll('whatsapp')}
                        className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                      >
                        {copiedKey === 'all' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        Copy all messages
                      </button>
                      <div className="text-[10px] text-slate-400 mt-1.5">
                        {scopedItems.filter((i) => i.phone).length} recipients
                      </div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-4">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700">
                        <Mail className="w-3.5 h-3.5" /> Email
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText('email', `${preview.subject}\n\n${scopedItems[0]?.message || ''}`)}
                        className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold hover:bg-sky-700"
                      >
                        {copiedKey === 'email' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        Copy subject + body
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          copyText('ids', scopedItems.filter((i) => i.email).map((i) => i.email).join(', '))
                        }
                        className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600"
                      >
                        Copy {scopedItems.filter((i) => i.email).length} email IDs
                      </button>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-100 text-xs font-bold text-slate-900">
                      Recipients ({scopedItems.length})
                    </div>
                    <div className="max-h-[400px] overflow-y-auto divide-y divide-slate-50">
                      {scopedItems.map((i) => (
                        <div key={i.student_id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                          <div className="flex-1 min-w-[150px]">
                            <div className="text-[11px] font-semibold text-slate-800">
                              {i.student_name}
                              <span className="text-slate-400 font-normal"> · {i.class_name}</span>
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {i.email || 'no email'} · {i.phone || 'no phone'}
                            </div>
                          </div>
                          <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                            {i.balance > 0 ? inr(i.balance) : 'No dues'}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => copyText(`m${i.student_id}`, i.message)}
                              className="px-2 py-1 rounded-md border border-slate-200 text-[10px] font-bold text-slate-600"
                            >
                              {copiedKey === `m${i.student_id}` ? 'Copied' : 'Copy'}
                            </button>
                            {i.whatsapp_url && (
                              <a
                                href={i.whatsapp_url}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold"
                              >
                                WA
                              </a>
                            )}
                            {i.mailto_url && (
                              <a
                                href={i.mailto_url}
                                className="px-2 py-1 rounded-md bg-sky-50 text-sky-700 text-[10px] font-bold"
                              >
                                Mail
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ── AUTO EMAIL (SMTP) ─────────────────────────────────────── */}
          {tab === 'auto' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Zap className="w-3.5 h-3.5 text-brand-600" /> Auto dispatch
                </div>
                <div className="flex flex-wrap gap-2">
                  {['email', 'whatsapp', 'sms'].map((key) => {
                    const meta = CHANNEL_META[key];
                    const Icon = meta.icon;
                    const on = emailChannels[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setEmailChannels((p) => ({ ...p, [key]: !p[key] }))}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-semibold ${
                          on ? meta.tone : 'bg-white text-slate-400 border-slate-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" /> {meta.label}
                        {!providers[key]?.ready && <span className="text-[9px]">TEST</span>}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={sending}
                  onClick={handleAutoEmail}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 disabled:opacity-50"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {sending ? 'Dispatching…' : 'Dispatch reminders'}
                </button>
                <p className="text-[10px] text-slate-400 leading-relaxed">
                  Email sends live with SMTP configured; WhatsApp &amp; SMS stay queued until the Pro API is connected.
                </p>
                {result && (
                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {[
                      ['Sent', result.counts.sent, 'text-emerald-700 bg-emerald-50'],
                      ['Queued', result.counts.queued, 'text-amber-700 bg-amber-50'],
                      ['Skipped', result.counts.skipped, 'text-slate-600 bg-slate-100'],
                      ['Failed', result.counts.failed, 'text-rose-600 bg-rose-50'],
                    ].map(([l, v, cls]) => (
                      <div key={l} className={`rounded-lg px-2 py-1.5 text-center ${cls}`}>
                        <div className="text-sm font-bold tabular-nums">{v}</div>
                        <div className="text-[9px] font-semibold">{l}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                  <Crown className="w-3.5 h-3.5" /> Pro API Automation
                </div>
                <p className="text-[11px] text-amber-900/70 mt-1.5 leading-relaxed">
                  WhatsApp Cloud API &amp; SMS gateway with delivery reports, retries and full auto-pilot.
                </p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {['WhatsApp Cloud API', 'SMS / DLT', 'Delivery webhooks', 'Auto retry'].map((t) => (
                    <span
                      key={t}
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-amber-200 text-amber-700"
                    >
                      {t}
                    </span>
                  ))}
                </div>
                <div className="mt-3 text-[10px] font-bold text-amber-700">Coming soon from Super Admin</div>
              </div>
            </div>
          )}

          {/* ── SCHEDULED ─────────────────────────────────────────────── */}
          {tab === 'scheduled' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-brand-600" /> New schedule
                </div>
                <input
                  value={scheduleForm.name}
                  onChange={(e) => setScheduleForm({ ...scheduleForm, name: e.target.value })}
                  placeholder="Schedule name"
                  className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={scheduleForm.audience_class}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, audience_class: e.target.value })}
                    className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                  >
                    <option value="ALL">All classes</option>
                    {classes.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    value={scheduleForm.send_time}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, send_time: e.target.value })}
                    className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                  <select
                    value={scheduleForm.repeat_mode}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, repeat_mode: e.target.value })}
                    className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                  >
                    {Object.entries(REPEAT_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={scheduleForm.run_date}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, run_date: e.target.value })}
                    className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['email', 'whatsapp', 'sms'].map((key) => {
                    const meta = CHANNEL_META[key];
                    const Icon = meta.icon;
                    const on = scheduleForm.channels[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          setScheduleForm({
                            ...scheduleForm,
                            channels: { ...scheduleForm.channels, [key]: !on },
                          })
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold ${
                          on ? meta.tone : 'bg-white text-slate-400 border-slate-200'
                        }`}
                      >
                        <Icon className="w-3 h-3" /> {meta.label}
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={scheduleForm.is_active}
                    onChange={(e) => setScheduleForm({ ...scheduleForm, is_active: e.target.checked })}
                    className="w-3.5 h-3.5 accent-brand-600"
                  />
                  Active
                </label>
                <button
                  type="button"
                  disabled={savingSchedule}
                  onClick={createSchedule}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 disabled:opacity-50"
                >
                  {savingSchedule ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarClock className="w-3.5 h-3.5" />}
                  Save schedule
                </button>
              </div>

              <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-100 text-xs font-bold text-slate-900">
                  Schedules ({data?.schedules?.length || 0})
                </div>
                {(data?.schedules || []).length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">No schedules yet.</div>
                ) : (
                  <div className="divide-y divide-slate-50">
                    {data.schedules.map((s) => (
                      <div key={s.id} className="px-4 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-bold text-slate-900">{s.name}</div>
                            <div className="text-[10px] text-slate-500">
                              {s.audience_class === 'ALL' ? 'All classes' : s.audience_class} ·{' '}
                              {REPEAT_LABEL[s.repeat_mode] || s.repeat_mode} · {s.send_time}
                              {s.run_date ? ` · ${s.run_date}` : ''}
                            </div>
                          </div>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                              s.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {s.is_active ? 'ACTIVE' : 'PAUSED'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1.5">
                          {s.channels.map((c) => (
                            <span
                              key={c}
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${CHANNEL_META[c]?.tone || ''}`}
                            >
                              {CHANNEL_META[c]?.label || c}
                            </span>
                          ))}
                          <span className="text-[10px] text-slate-400 ml-auto">
                            {s.last_run_at ? prettyDate(s.last_run_at) : 'never'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-2">
                          <button
                            type="button"
                            onClick={() => runSchedule(s)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-brand-50 text-brand-700 text-[10px] font-bold"
                          >
                            <Play className="w-3 h-3" /> Run
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleSchedule(s)}
                            className="px-2 py-1 rounded-md border border-slate-200 text-[10px] font-semibold text-slate-600"
                          >
                            {s.is_active ? 'Pause' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSchedule(s)}
                            className="px-2 py-1 rounded-md text-[10px] font-semibold text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Activity */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 text-xs font-bold text-slate-900">Recent activity</div>
            {(data?.logs || []).length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">No reminders sent yet.</div>
            ) : (
              <div className="max-h-[240px] overflow-y-auto divide-y divide-slate-50">
                {data.logs.map((l) => {
                  const meta = CHANNEL_META[l.channel] || CHANNEL_META.email;
                  const Icon = meta.icon;
                  return (
                    <div key={l.id} className="flex items-center gap-2.5 px-4 py-2">
                      <Icon className={`w-3.5 h-3.5 ${meta.tone.split(' ')[0]}`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-[11px] font-semibold text-slate-800 truncate">
                          {l.student_name}
                          <span className="text-slate-400 font-normal"> · {l.class_name}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {meta.label} · {l.contact || '—'} · {l.mode}
                        </div>
                      </div>
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                          l.status === 'sent' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {l.status.toUpperCase()}
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums w-24 text-right">
                        {prettyDate(l.created_at)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
