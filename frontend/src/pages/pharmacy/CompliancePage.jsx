import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Download, ExternalLink, ImagePlus, Loader2, Printer, QrCode, Save, Send, ShieldCheck, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../../api/client';
import { Badge, Field, btnGhost, btnPrimary, inputCls } from './pharmacyUi';

const EMPTY = {
  dl_number: '',
  dl_form: '20',
  dl_holder_name: '',
  dl_issuing_authority: '',
  dl_valid_from: '',
  dl_valid_to: '',
  dl_cert_url: '',
  pharmacist_name: '',
  pharmacist_reg_no: '',
  pharmacist_council: '',
  pharmacist_valid_from: '',
  pharmacist_valid_to: '',
  pharmacist_photo_url: '',
  premises_line1: '',
  premises_line2: '',
  premises_city: '',
  premises_state: '',
  premises_pin: '',
  premises_phone: '',
  is_hospital_pharmacy: false,
};

function Section({ icon: Icon, title, hint, children }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center gap-2">
        <Icon className="h-4 w-4 text-brand-600" />
        <div>
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
          {hint ? <p className="text-[10px] text-slate-400">{hint}</p> : null}
        </div>
      </div>
      {children}
    </div>
  );
}

export default function CompliancePage() {
  const [draft, setDraft] = useState(EMPTY);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const photoRef = useRef(null);
  const certRef = useRef(null);

  const set = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/pharmacy/compliance');
      setDraft({ ...EMPTY, ...(res.draft || {}) });
      setMeta(res);
    } catch (err) {
      toast.error(err.message || 'Could not load compliance details');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadQr = useCallback(async () => {
    try {
      const res = await apiFetch('/pharmacy/compliance/qr.png?size=512');
      const blob = await res.blob();
      setQrUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
    } catch {
      setQrUrl('');
    }
  }, []);

  useEffect(() => {
    if (meta?.slug) loadQr();
  }, [meta?.slug, loadQr]);

  async function saveDraft() {
    setBusy('save');
    try {
      const res = await apiFetch('/pharmacy/compliance', { method: 'PUT', body: JSON.stringify(draft) });
      setDraft({ ...EMPTY, ...(res.draft || {}) });
      toast.success('Compliance details saved as draft');
    } catch (err) {
      toast.error(err.message || 'Could not save');
    } finally {
      setBusy('');
    }
  }

  async function publish() {
    setBusy('publish');
    try {
      const res = await apiFetch('/pharmacy/compliance/publish', { method: 'POST' });
      toast.success('Compliance details published — the QR now shows them');
      await load();
      loadQr();
      setMeta((m) => (m ? { ...m, is_published: true, public_path: res.public_path } : m));
    } catch (err) {
      toast.error(err.message || 'Could not publish');
    } finally {
      setBusy('');
    }
  }

  async function unpublish() {
    if (!window.confirm('Unpublish compliance details? The public page will stop serving them.')) return;
    setBusy('unpublish');
    try {
      await apiFetch('/pharmacy/compliance/unpublish', { method: 'POST' });
      toast.success('Compliance details unpublished');
      await load();
    } catch (err) {
      toast.error(err.message || 'Could not unpublish');
    } finally {
      setBusy('');
    }
  }

  async function uploadPhoto(file) {
    if (!file) return;
    setBusy('photo');
    const body = new FormData();
    body.append('file', file);
    try {
      const res = await apiFetch('/media/gallery-photo', { method: 'POST', body });
      setDraft((d) => ({ ...d, pharmacist_photo_url: res.url }));
      toast.success('Pharmacist photo uploaded');
    } catch (err) {
      toast.error(err.message || 'Could not upload photo');
    } finally {
      setBusy('');
      if (photoRef.current) photoRef.current.value = '';
    }
  }

  async function uploadCert(file) {
    if (!file) return;
    setBusy('cert');
    const body = new FormData();
    body.append('file', file);
    try {
      const res = await apiFetch('/media/compliance-cert', { method: 'POST', body });
      setDraft((d) => ({ ...d, dl_cert_url: res.url }));
      toast.success('Licence certificate uploaded');
    } catch (err) {
      toast.error(err.message || 'Could not upload certificate');
    } finally {
      setBusy('');
      if (certRef.current) certRef.current.value = '';
    }
  }

  function copyLink() {
    const url = meta?.public_path || '';
    if (!url) return;
    navigator.clipboard?.writeText(url).then(
      () => toast.success('Public link copied'),
      () => toast.error('Could not copy link')
    );
  }

  const published = !!meta?.is_published;

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <ShieldCheck className="h-5 w-5 text-brand-600" /> UP FSDA Compliance &amp; Licences
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Publish your drug licence, registered pharmacist, premises and stock for the counter QR.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={published ? 'green' : 'amber'}>{published ? 'Published' : 'Draft only'}</Badge>
          {published ? (
            <button type="button" className={btnGhost} onClick={unpublish} disabled={!!busy}>
              {busy === 'unpublish' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Unpublish
            </button>
          ) : null}
          <button type="button" className={btnGhost} onClick={saveDraft} disabled={!!busy}>
            {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save draft
          </button>
          <button type="button" className={btnPrimary} onClick={publish} disabled={!!busy}>
            {busy === 'publish' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Publish
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 p-8 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading compliance details…
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Section icon={ShieldCheck} title="Drug Licence" hint="Form 20 / 21 as printed on your licence.">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Licence number">
                  <input value={draft.dl_number} onChange={set('dl_number')} className={inputCls} placeholder="DL/UP/20B/12345" />
                </Field>
                <Field label="Form">
                  <select value={draft.dl_form} onChange={set('dl_form')} className={inputCls}>
                    <option value="20">Form 20 (Retail)</option>
                    <option value="21">Form 21 (Wholesale)</option>
                  </select>
                </Field>
                <Field label="Licence holder name">
                  <input value={draft.dl_holder_name} onChange={set('dl_holder_name')} className={inputCls} />
                </Field>
                <Field label="Issuing authority">
                  <input value={draft.dl_issuing_authority} onChange={set('dl_issuing_authority')} className={inputCls} placeholder="Drug Licensing Authority, Lucknow" />
                </Field>
                <Field label="Valid from">
                  <input type="date" value={draft.dl_valid_from} onChange={set('dl_valid_from')} className={inputCls} />
                </Field>
                <Field label="Valid to">
                  <input type="date" value={draft.dl_valid_to} onChange={set('dl_valid_to')} className={inputCls} />
                </Field>
              </div>
              <div className="mt-3">
                <Field label="Licence certificate (PDF / image)">
                  <div className="flex items-center gap-2">
                    <input ref={certRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => uploadCert(e.target.files?.[0])} className="hidden" id="cert-upload" />
                    <label htmlFor="cert-upload" className={`${btnGhost} cursor-pointer`}>
                      {busy === 'cert' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} Upload certificate
                    </label>
                    {draft.dl_cert_url ? (
                      <a href={resolveMediaUrl(draft.dl_cert_url)} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-brand-700 hover:underline">
                        View uploaded certificate
                      </a>
                    ) : null}
                  </div>
                </Field>
              </div>
            </Section>

            <Section icon={ShieldCheck} title="Registered Pharmacist" hint="Name, registration number and photograph as per the state pharmacy council.">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Pharmacist full name">
                  <input value={draft.pharmacist_name} onChange={set('pharmacist_name')} className={inputCls} />
                </Field>
                <Field label="Registration number">
                  <input value={draft.pharmacist_reg_no} onChange={set('pharmacist_reg_no')} className={inputCls} />
                </Field>
                <Field label="State pharmacy council">
                  <input value={draft.pharmacist_council} onChange={set('pharmacist_council')} className={inputCls} placeholder="UP Pharmacy Council" />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Valid from">
                    <input type="date" value={draft.pharmacist_valid_from} onChange={set('pharmacist_valid_from')} className={inputCls} />
                  </Field>
                  <Field label="Valid to">
                    <input type="date" value={draft.pharmacist_valid_to} onChange={set('pharmacist_valid_to')} className={inputCls} />
                  </Field>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <input ref={photoRef} type="file" accept="image/*" onChange={(e) => uploadPhoto(e.target.files?.[0])} className="hidden" id="photo-upload" />
                <label htmlFor="photo-upload" className={`${btnGhost} cursor-pointer`}>
                  {busy === 'photo' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} Upload photo
                </label>
                {draft.pharmacist_photo_url ? (
                  <img src={resolveMediaUrl(draft.pharmacist_photo_url)} alt="Pharmacist" className="h-14 w-14 rounded-xl border border-slate-200 object-cover" />
                ) : null}
              </div>
            </Section>

            <Section icon={ShieldCheck} title="Licensed Premises" hint="The address printed on the drug licence.">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Address line 1">
                  <input value={draft.premises_line1} onChange={set('premises_line1')} className={inputCls} />
                </Field>
                <Field label="Address line 2">
                  <input value={draft.premises_line2} onChange={set('premises_line2')} className={inputCls} />
                </Field>
                <Field label="City">
                  <input value={draft.premises_city} onChange={set('premises_city')} className={inputCls} />
                </Field>
                <Field label="State">
                  <input value={draft.premises_state} onChange={set('premises_state')} className={inputCls} placeholder="Uttar Pradesh" />
                </Field>
                <Field label="PIN code">
                  <input value={draft.premises_pin} onChange={set('premises_pin')} className={inputCls} />
                </Field>
                <Field label="Phone">
                  <input value={draft.premises_phone} onChange={set('premises_phone')} className={inputCls} />
                </Field>
              </div>
            </Section>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={!!draft.is_hospital_pharmacy} onChange={set('is_hospital_pharmacy')} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
                <span>
                  <span className="block text-xs font-bold text-slate-900">Hospital / in-patient pharmacy</span>
                  <span className="block text-[10px] text-slate-500">
                    Publishes PTR (procurement price), PTC (consumer price) and MRP for every medicine, as required for hospital pharmacies.
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center">
              <h2 className="mb-1 text-sm font-bold text-slate-900">Counter QR</h2>
              <p className="mb-3 text-[11px] text-slate-500">Print this at the counter. It opens the public compliance page.</p>
              {qrUrl ? (
                <img src={qrUrl} alt="Compliance QR" className="mx-auto h-44 w-44 rounded-xl border border-slate-200 p-1" />
              ) : (
                <div className="mx-auto flex h-44 w-44 items-center justify-center rounded-xl border border-dashed border-slate-200 text-[11px] text-slate-400">
                  <QrCode className="mr-1 h-4 w-4" /> No QR yet
                </div>
              )}
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <a href={qrUrl || '#'} download={`compliance-${meta?.slug || 'store'}.png`} className={`${btnGhost} ${qrUrl ? '' : 'pointer-events-none opacity-50'}`}>
                  <Download className="h-3.5 w-3.5" /> PNG
                </a>
                <button type="button" className={btnGhost} onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" /> Print poster
                </button>
              </div>
              {!meta?.slug ? <p className="mt-2 text-[10px] text-amber-600">Create your website to get a public URL.</p> : null}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h2 className="mb-2 text-sm font-bold text-slate-900">Public link</h2>
              <div className="break-all rounded-lg bg-slate-50 px-2 py-1.5 text-[10px] text-slate-600">{meta?.public_path || '—'}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={btnGhost} onClick={copyLink}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
                <a href={meta?.public_path || '#'} target="_blank" rel="noreferrer" className={`${btnGhost} ${meta?.public_path ? '' : 'pointer-events-none opacity-50'}`}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open
                </a>
              </div>
              <div className="mt-3 text-[10px] text-slate-500">
                {meta?.site_live ? 'Website is live.' : 'Website is not published yet — the compliance page still works.'}
              </div>
              {meta?.published_at ? (
                <div className="mt-2 text-[10px] text-slate-400">Last published {new Date(meta.published_at).toLocaleString('en-IN')}</div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Printable counter poster */}
      <div className="hidden print:block">
        <h1 className="text-2xl font-bold">Scan for medicine stock &amp; licences</h1>
        <p className="text-sm">{draft.dl_number ? `Drug licence: ${draft.dl_number}` : ''}</p>
        <p className="text-sm">{draft.premises_line1} {draft.premises_line2} {draft.premises_city} {draft.premises_state} {draft.premises_pin}</p>
        {qrUrl ? <img src={qrUrl} alt="QR" className="mt-4 h-64 w-64" /> : null}
        {meta?.public_path ? <p className="mt-2 text-xs break-all">{meta.public_path}</p> : null}
      </div>
    </div>
  );
}
