import React, { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';

const emptyForm = {
  is_enabled: false,
  host: '',
  port: 587,
  smtp_user: '',
  password: '',
  from_email: '',
  from_name: '',
};

export default function EnquiryEmailDelivery() {
  const [form, setForm] = useState(emptyForm);
  const [meta, setMeta] = useState({ transport: 'platform', has_password: false, ready: false });
  const [busy, setBusy] = useState('');
  const [hidden, setHidden] = useState(false);

  async function load() {
    try {
      const res = await apiFetch('/website/email-smtp');
      setForm({
        is_enabled: Boolean(res.is_enabled),
        host: res.host || '',
        port: res.port || 587,
        smtp_user: res.smtp_user || '',
        password: '',
        from_email: res.from_email || '',
        from_name: res.from_name || '',
      });
      setMeta({
        transport: res.transport || 'platform',
        has_password: Boolean(res.has_password),
        ready: Boolean(res.ready),
      });
    } catch (err) {
      if (err?.status === 402 || err?.status === 403) setHidden(true);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (hidden) return null;

  const set = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  async function save(event) {
    event.preventDefault();
    setBusy('save');
    try {
      const res = await apiFetch('/website/email-smtp', {
        method: 'PUT',
        body: JSON.stringify({ ...form, port: Number(form.port || 587) }),
      });
      setMeta({
        transport: res.transport || 'platform',
        has_password: Boolean(res.has_password),
        ready: Boolean(res.ready),
      });
      setForm((prev) => ({ ...prev, password: '' }));
      toast.success('Enquiry email settings saved.');
    } catch (err) {
      toast.error(err.message || 'Could not save SMTP settings.');
    } finally {
      setBusy('');
    }
  }

  async function sendTest() {
    setBusy('test');
    try {
      const res = await apiFetch('/website/email-smtp/test', { method: 'POST' });
      if (res.status === 'sent') toast.success(`Test email sent to ${res.to_email}.`);
      else toast.message(res.detail || 'SMTP is not configured; test was logged only.');
    } catch (err) {
      toast.error(err.message || 'Could not send the test email.');
    } finally {
      setBusy('');
    }
  }

  const usingOwn = meta.transport === 'tenant_smtp';

  return (
    <form onSubmit={save} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Mail className="w-4 h-4 text-brand-600" />
            Enquiry email delivery
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {usingOwn
              ? 'Enquiry mail currently leaves through your SMTP mailbox.'
              : 'Enquiry mail currently leaves through SmartWeb Brevo. Add your SMTP to send from your own mailbox.'}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${usingOwn ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'}`}>
          {usingOwn ? 'Client SMTP' : 'SmartWeb Brevo'}
        </span>
      </div>

      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
        <input type="checkbox" checked={form.is_enabled} onChange={set('is_enabled')} />
        Use my SMTP for enquiry emails
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-slate-600">
          SMTP host
          <input value={form.host} onChange={set('host')} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder="smtp.yourdomain.com" />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          Port
          <input type="number" value={form.port} onChange={set('port')} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          SMTP login
          <input value={form.smtp_user} onChange={set('smtp_user')} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          SMTP password
          <input type="password" value={form.password} onChange={set('password')} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" placeholder={meta.has_password ? 'Saved — leave blank to keep' : ''} />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          From email
          <input type="email" value={form.from_email} onChange={set('from_email')} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          From name
          <input value={form.from_name} onChange={set('from_name')} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy === 'save'} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
          {busy === 'save' ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={sendTest} disabled={busy === 'test'} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-50">
          {busy === 'test' ? 'Sending…' : 'Send test'}
        </button>
      </div>
    </form>
  );
}
