import { sessionRange } from '../lib/session';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bus,
  Calculator,
  Camera,
  Check,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  Printer,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, resolveMediaUrl } from '../api/client';

const CLASSES = [
  'Nursery', 'LKG', 'UKG',
  'Class I', 'Class II', 'Class III', 'Class IV', 'Class V',
  'Class VI', 'Class VII', 'Class VIII', 'Class IX', 'Class X',
  'Class XI (Science)', 'Class XI (Commerce)', 'Class XI (Humanities)', 'Class XII',
];

const BUS_SLABS = [
  { label: 'No Bus', fee: 0 },
  { label: 'Within 0km–5km Distance', fee: 3000 },
  { label: 'Within 6km–10km Distance', fee: 4500 },
  { label: 'Within 11km–15km Distance', fee: 6000 },
  { label: 'Above 15km Distance', fee: 7500 },
];

const DEFAULT_INSTALMENTS = [
  { duration: '1st Instalment (1 Apr–30 Jul)', due_date: '2026-07-30', percentage: 40 },
  { duration: '2nd Instalment (1 Aug–30 Nov)', due_date: '2026-11-30', percentage: 30 },
  { duration: '3rd Instalment (1 Dec–31 Mar)', due_date: '2027-03-31', percentage: 30 },
];

const STATUS_OPTIONS = [
  { value: 'new', label: 'New Inquiry' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'test_scheduled', label: 'Test / Interview' },
  { value: 'approved', label: 'Approved' },
  { value: 'enrolled', label: 'Enrolled' },
  { value: 'rejected', label: 'Declined' },
];

function todayFormatted() {
  const d = new Date();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function fmtMoney(n) {
  const val = Number(n || 0);
  return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function buildInstalments(slabs, totalFee) {
  const t = Math.max(0, Number(totalFee || 0));
  const list = (slabs && slabs.length) ? slabs : DEFAULT_INSTALMENTS;
  let remaining = t;
  return list.map((s, idx) => {
    const pct = Number(s.percentage ?? 0);
    let fee;
    if (idx === list.length - 1) {
      fee = remaining;
    } else {
      fee = Math.floor(t * pct / 100);
    }
    remaining = Math.max(0, remaining - fee);
    return {
      duration: s.label || s.duration || `Instalment ${idx + 1}`,
      due_date: s.due_date || '',
      fee: Math.max(0, fee),
      paid: 0,
    };
  });
}

function applyConfigToForm(prev, cls, cfg, slabs) {
  const tuition = cfg ? Number(cfg.tuition_fee || 0) : Number(prev.tuition_fee || 0);
  const practical = cfg ? Number(cfg.practical_fee || 0) : Number(prev.practical_fee || 0);
  const development = cfg ? Number(cfg.development_fee || 0) : Number(prev.development_fee || 0);
  const keepDist = slabs.some((b) => b.label === prev.bus_distance) ? prev.bus_distance : (slabs[0]?.label || 'No Bus');
  const busFee = slabs.find((b) => b.label === keepDist)?.fee ?? Number(prev.bus_fee || 0);
  const total = tuition + practical + development + busFee;
  const instSlabs = cfg && Array.isArray(cfg.instalments) && cfg.instalments.length ? cfg.instalments : DEFAULT_INSTALMENTS;
  return {
    ...prev,
    applying_class: cls,
    tuition_fee: tuition,
    practical_fee: practical,
    development_fee: development,
    bus_distance: keepDist,
    bus_fee: busFee,
    instalments: buildInstalments(instSlabs, total),
  };
}

function buildInitialState(initialApp, meta) {
  const fd = initialApp?.form_data || {};
  const existingInst = Array.isArray(fd.instalments) ? fd.instalments : [];
  return {
    application_id: initialApp?.id || null,
    registration_no: fd.registration_no || initialApp?.registration_no || meta?.next_registration_no || '1',
    admission_date: fd.admission_date || todayFormatted(),
    academic_session: fd.academic_session || initialApp?.academic_session || meta?.academic_session || sessionRange(),
    photo_url: fd.photo_url || initialApp?.photo_url || '',
    student_name: fd.student_name || initialApp?.student_name || '',
    gender: fd.gender || initialApp?.gender || 'Male',
    dob: fd.dob || initialApp?.dob || '',
    applying_class: fd.applying_class || initialApp?.applying_class || 'Class I',
    section: fd.section || initialApp?.section || 'A',
    aadhar_no: fd.aadhar_no || initialApp?.aadhar_no || '',
    address: fd.address || initialApp?.address || '',
    previous_school: fd.previous_school || initialApp?.previous_school || '',
    father_name: fd.father_name || initialApp?.parent_name || '',
    mother_name: fd.mother_name || initialApp?.mother_name || '',
    father_occupation: fd.father_occupation || initialApp?.father_occupation || '',
    phone: fd.phone || initialApp?.phone || '',
    email: fd.email || initialApp?.email || '',
    tuition_fee: Number(fd.tuition_fee ?? 0),
    practical_fee: Number(fd.practical_fee ?? 0),
    development_fee: Number(fd.development_fee ?? 0),
    bus_distance: fd.bus_distance || 'No Bus',
    bus_fee: Number(fd.bus_fee ?? (initialApp && !fd.total_fee ? 0 : 6000)),
    instalments: existingInst.length
      ? existingInst.map((x) => ({
          duration: x.duration || x.label || 'Instalment',
          due_date: x.due_date || '',
          fee: Number(x.fee || 0),
          paid: Number(x.paid || 0),
        }))
      : [],
    payment_mode: fd.payment_mode || 'Cash',
    admission_mode: initialApp?.source === 'school_website' ? 'online' : 'offline',
    status: initialApp?.status || 'enrolled',
    notes: fd.notes || initialApp?.notes || '',
  };
}

export default function OfficialAdmissionForm({
  initialApplication = null,
  initialMode = 'entry', // 'entry' | 'print'
  onModeChange,
  onSaved,
  onDeleteRequest,
  onCancel,
}) {
  const [meta, setMeta] = useState({
    next_registration_no: '1',
    school_name: '',
    address: '',
    city: '',
    academic_session: sessionRange(),
    classes_offered: 'Nursery to Class XII',
  });
  const [form, setForm] = useState(() => buildInitialState(initialApplication, null));
  const [mode, setMode] = useState(initialMode);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savedBanner, setSavedBanner] = useState('');
  const [busSlabs, setBusSlabs] = useState(BUS_SLABS);
  const [step, setStep] = useState(1);
  const photoRef = useRef(null);
  const navigate = useNavigate();
  const feeConfigs = useMemo(() => (Array.isArray(meta.fee_configs) ? meta.fee_configs : []), [meta.fee_configs]);

  useEffect(() => {
    let active = true;
    apiFetch('/admissions/form-meta')
      .then((res) => {
        if (!active) return;
        setMeta(res);
        const configs = Array.isArray(res.fee_configs) ? res.fee_configs : [];
        setForm((prev) => {
          const next = {
            ...prev,
            registration_no: initialApplication?.form_data?.registration_no
              ? prev.registration_no
              : (res.next_registration_no || prev.registration_no),
            academic_session: prev.academic_session || res.academic_session || sessionRange(),
          };
          // Auto-populate default class fee + instalments for a new admission entry
          if (!initialApplication && (!prev.instalments || !prev.instalments.length)) {
            const cls = prev.applying_class || 'Class I';
            const cfg = configs.find((c) => c.class_name === cls);
            const slabs = cfg && Array.isArray(cfg.bus_slabs) && cfg.bus_slabs.length ? cfg.bus_slabs : BUS_SLABS;
            if (slabs) setBusSlabs(slabs);
            return applyConfigToForm(next, cls, cfg, slabs);
          }
          return next;
        });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [initialApplication?.id]);

  useEffect(() => {
    setForm(buildInitialState(initialApplication, meta));
    setSavedBanner('');
    setStep(1);
  }, [initialApplication?.id]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const totalFee = useMemo(() => (
    Math.max(0, Number(form.tuition_fee || 0))
    + Math.max(0, Number(form.practical_fee || 0))
    + Math.max(0, Number(form.development_fee || 0))
    + Math.max(0, Number(form.bus_fee || 0))
  ), [form.tuition_fee, form.practical_fee, form.development_fee, form.bus_fee]);

  const instalments = useMemo(() => {
    const list = form.instalments && form.instalments.length ? form.instalments : buildInstalments(DEFAULT_INSTALMENTS, totalFee);
    return list.map((r) => {
      const fee = Math.max(0, Number(r.fee || 0));
      const paid = Math.min(fee, Math.max(0, Number(r.paid || 0)));
      return { ...r, fee, paid, due: Math.max(0, fee - paid) };
    });
  }, [form.instalments, totalFee]);

  const totalPaid = useMemo(() => instalments.reduce((s, r) => s + r.paid, 0), [instalments]);
  const totalDue = useMemo(() => instalments.reduce((s, r) => s + r.due, 0), [instalments]);
  const instalmentTotal = useMemo(() => instalments.reduce((s, r) => s + r.fee, 0), [instalments]);
  const isEditing = Boolean(form.application_id);
  const isAlreadyEnrolled = Boolean(initialApplication?.enrolled_student_id);

  const STEPS = [
    { id: 1, title: 'Student Details', hint: 'Personal & academic profile', icon: User },
    { id: 2, title: 'Parent / Guardian', hint: 'Contact & booking details', icon: Users },
    { id: 3, title: 'Fee Structure', hint: 'Instalment schedule & payment', icon: Calculator },
  ];

  function stepIssues(target = step) {
    const errs = [];
    if (target >= 1) {
      if (!form.student_name.trim()) errs.push("Student's full name is required");
      if (!form.applying_class) errs.push('Select the applying class');
    }
    if (target >= 2) {
      if (!form.father_name.trim()) errs.push("Father / Guardian name is required");
      if (!String(form.phone || '').trim()) errs.push("Parent's mobile number is required");
      else if (String(form.phone).replace(/[^0-9]/g, '').length < 10) errs.push('Enter a valid 10-digit mobile number');
    }
    return errs;
  }

  function goStep(next) {
    if (next > step) {
      const errs = stepIssues(step);
      if (errs.length) {
        toast.error(errs[0]);
        return;
      }
    }
    setStep(Math.min(3, Math.max(1, next)));
  }

  const classFeeConfig = useMemo(
    () => feeConfigs.find((c) => c.class_name === form.applying_class) || null,
    [feeConfigs, form.applying_class],
  );

  function goToFeeSetup() {
    navigate(`/fees?tab=config&class=${encodeURIComponent(form.applying_class || '')}`);
  }

  function setField(key, val) {
    setForm((prev) => ({ ...prev, [key]: val }));
  }

  function renderStepFooter() {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
        <span className="text-[11px] text-slate-400">
          {step === 1 && 'Passport photo & personal details'}
          {step === 2 && 'Parent contact is used for receipts & reminders'}
          {step === 3 && 'Adjust any amount before saving the admission'}
        </span>
        <div className="flex items-center gap-2">
          {step > 1 && (
            <button
              type="button"
              onClick={() => goStep(step - 1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>
          )}
          {step < 3 && (
            <button
              type="button"
              onClick={() => goStep(step + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-xs"
            >
              Next <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }

  function handleClassChange(cls) {
    const cfg = feeConfigs.find((c) => c.class_name === cls);
    const slabs = cfg && Array.isArray(cfg.bus_slabs) && cfg.bus_slabs.length ? cfg.bus_slabs : BUS_SLABS;
    setBusSlabs(slabs);
    setForm((prev) => applyConfigToForm(prev, cls, cfg, slabs));
  }

  function handleBusSlabChange(label) {
    const slab = busSlabs.find((b) => b.label === label);
    setForm((prev) => ({
      ...prev,
      bus_distance: label,
      bus_fee: slab ? slab.fee : prev.bus_fee,
    }));
  }

  function updateInstalment(idx, patch) {
    setForm((prev) => {
      const list = (prev.instalments && prev.instalments.length ? prev.instalments : buildInstalments(DEFAULT_INSTALMENTS, totalFee)).map((x) => ({ ...x }));
      list[idx] = { ...list[idx], ...patch };
      return { ...prev, instalments: list };
    });
  }

  function addInstalment() {
    setForm((prev) => {
      const list = (prev.instalments && prev.instalments.length ? prev.instalments : buildInstalments(DEFAULT_INSTALMENTS, totalFee)).map((x) => ({ ...x }));
      const n = list.length + 1;
      list.push({ duration: `${n}th Instalment`, due_date: '', fee: 0, paid: 0 });
      return { ...prev, instalments: list };
    });
  }

  function removeInstalment(idx) {
    setForm((prev) => {
      const list = (prev.instalments || []).map((x) => ({ ...x }));
      list.splice(idx, 1);
      return { ...prev, instalments: list };
    });
  }

  function resplitInstalments() {
    setForm((prev) => ({ ...prev, instalments: buildInstalments(DEFAULT_INSTALMENTS, totalFee) }));
  }

  async function handlePhotoUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/media/gallery-photo', { method: 'POST', body: fd });
      setField('photo_url', res.url);
      toast.success('Passport photo uploaded');
    } catch (err) {
      toast.error(err.message || 'Photo upload failed');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  function switchMode(next) {
    setMode(next);
    onModeChange?.(next);
  }

  function handleReset() {
    const base = buildInitialState(null, meta);
    const cls = base.applying_class || 'Class I';
    const cfg = feeConfigs.find((c) => c.class_name === cls);
    const slabs = cfg && Array.isArray(cfg.bus_slabs) && cfg.bus_slabs.length ? cfg.bus_slabs : BUS_SLABS;
    setBusSlabs(slabs);
    setForm(applyConfigToForm(base, cls, cfg, slabs));
    setSavedBanner('');
    setStep(1);
    switchMode('entry');
  }

  async function handleSave(enrollNow = true) {
    if (!form.student_name.trim() || !form.father_name.trim() || !form.phone.trim()) {
      toast.error("Please fill Student's Full Name, Father's Name, and Parent Mobile No.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        application_id: form.application_id,
        registration_no: String(form.registration_no || '').trim(),
        admission_date: form.admission_date,
        academic_session: form.academic_session,
        photo_url: form.photo_url,
        student_name: form.student_name.trim(),
        gender: form.gender,
        dob: form.dob,
        applying_class: form.applying_class,
        section: form.section || 'A',
        aadhar_no: form.aadhar_no,
        address: form.address,
        previous_school: form.previous_school,
        father_name: form.father_name.trim(),
        mother_name: form.mother_name,
        father_occupation: form.father_occupation,
        phone: form.phone.trim(),
        email: form.email,
        tuition_fee: Number(form.tuition_fee || 0),
        practical_fee: Number(form.practical_fee || 0),
        development_fee: Number(form.development_fee || 0),
        bus_distance: form.bus_distance,
        bus_fee: Number(form.bus_fee || 0),
        instalments: instalments.map((r) => ({
          duration: r.duration,
          due_date: r.due_date,
          fee: r.fee,
          paid: r.paid,
        })),
        payment_mode: form.payment_mode,
        admission_mode: form.admission_mode,
        status: enrollNow ? 'enrolled' : (form.status === 'enrolled' ? 'approved' : form.status),
        notes: form.notes,
        enroll_now: enrollNow,
      };

      const url = form.application_id
        ? `/admissions/${form.application_id}/official-form`
        : '/admissions/official-form';
      const method = form.application_id ? 'PUT' : 'POST';

      const res = await apiFetch(url, { method, body: JSON.stringify(payload) });
      setForm((prev) => ({
        ...prev,
        application_id: res.admission.id,
        status: res.admission.status,
      }));
      const msg = isEditing
        ? `Record updated (${res.admission_no || `Reg #${form.registration_no}`}) — Student & Fee Ledger synced.`
        : enrollNow
          ? `Student enrolled (${res.admission_no}) — instalment fee entries synced to Fee Register.`
          : `Admission entry saved (Reg #${form.registration_no}).`;
      setSavedBanner(msg);
      toast.success(isEditing ? 'Admission record updated' : (enrollNow ? 'Student enrolled successfully' : 'Admission draft saved'));
      onSaved?.(res);
    } catch (err) {
      toast.error(err.message || 'Could not save admission record');
    } finally {
      setSaving(false);
    }
  }

  function handlePrint() {
    switchMode('print');
    setTimeout(() => window.print(), 140);
  }

  const locationLine = [meta.school_name, meta.address || meta.city].filter(Boolean).join(', ');
  const ycInput =
    'w-full min-w-0 px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600 transition-colors';
  const ycLabel = 'block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1';

  return (
    <div className="space-y-4">
      {/* TOP WORKSPACE TOOLBAR (Hidden in Print) */}
      <div className="no-print bg-white rounded-2xl border border-slate-200/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to List
            </button>
          )}

          <span className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
            isEditing ? 'bg-blue-50 text-blue-700' : 'bg-emerald-50 text-emerald-700'
          }`}>
            {isEditing ? `Editing Reg #${form.registration_no}` : `New Reg #${form.registration_no}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New Blank
          </button>

          {isEditing && onDeleteRequest && (
            <button
              type="button"
              onClick={() => onDeleteRequest(initialApplication || { id: form.application_id, student_name: form.student_name })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 text-xs font-semibold text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {savedBanner && (
        <div className="no-print bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-emerald-800">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            {savedBanner}
          </span>
          <button
            type="button"
            onClick={handlePrint}
            className="px-3 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold hover:bg-emerald-800"
          >
            Print Admission Form
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODE 1: INDUSTRY YC-GRADE ADMISSION ENTRY FORM (CREATE & UPDATE) */}
      {/* ================================================================= */}
      {mode === 'entry' && (
        <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT 8 COLS: STEP-BY-STEP STRUCTURED ENTRY WIZARD */}
          <div className="lg:col-span-8 space-y-4">
            {/* STEP PROGRESS TRACKER */}
            <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-4 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-widest text-brand-700">Admission Entry</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">
                    Step {step} of 3 · {STEPS[step - 1].title}
                  </p>
                </div>
                <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Reg #{form.registration_no} · Session {form.academic_session}
                </span>
              </div>

              <div className="flex items-center">
                {STEPS.map((s, idx) => {
                  const done = step > s.id;
                  const active = step === s.id;
                  const Icon = done ? Check : s.icon;
                  return (
                    <React.Fragment key={s.id}>
                      <button
                        type="button"
                        onClick={() => goStep(s.id)}
                        className="flex items-center gap-2.5 min-w-0 group text-left flex-1"
                      >
                        <span
                          className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-xs font-bold border-2 transition-all ${
                            active
                              ? 'bg-brand-600 border-brand-600 text-white shadow-sm ring-4 ring-brand-100'
                              : done
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white border-slate-200 text-slate-400'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 hidden sm:block">
                          <span className={`block text-xs font-bold truncate ${active ? 'text-brand-700' : done ? 'text-emerald-700' : 'text-slate-500'}`}>
                            {s.title}
                          </span>
                          <span className="block text-[10px] text-slate-400 truncate">{s.hint}</span>
                        </span>
                      </button>
                      {idx < STEPS.length - 1 && (
                        <span className="shrink-0 px-1.5 sm:px-2.5 text-slate-300">
                          <ArrowRight className={`w-4 h-4 ${step > s.id ? 'text-emerald-500' : ''}`} />
                        </span>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            {/* STEP 1: Student Details + Passport Photo */}
            {step === 1 && (
            <section className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center">
                    <User className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Step 1 · Student Details</h2>
                    <p className="text-[11px] text-slate-500">{locationLine || 'School Campus'} · Session {form.academic_session}</p>
                  </div>
                </div>
                <span className="text-[11px] font-mono font-semibold text-slate-500">Reg #{form.registration_no}</span>
              </div>

              <div className="flex flex-col sm:flex-row gap-5 items-start">
                <div className="flex-1 min-w-0 w-full grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className={ycLabel}>Registration No.</label>
                    <input value={form.registration_no} onChange={(e) => setField('registration_no', e.target.value)} className={ycInput} />
                  </div>
                  <div>
                    <label className={ycLabel}>Admission Date</label>
                    <input value={form.admission_date} onChange={(e) => setField('admission_date', e.target.value)} className={ycInput} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={ycLabel}>Student&apos;s Full Name *</label>
                    <input required placeholder="Enter student full name" value={form.student_name} onChange={(e) => setField('student_name', e.target.value)} className={ycInput} />
                  </div>
                  <div>
                    <label className={ycLabel}>Gender</label>
                    <select value={form.gender} onChange={(e) => setField('gender', e.target.value)} className={ycInput}>
                      <option>Male</option>
                      <option>Female</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <div>
                    <label className={ycLabel}>Date of Birth</label>
                    <input type="date" value={form.dob} onChange={(e) => setField('dob', e.target.value)} className={ycInput} />
                  </div>
                  <div>
                    <label className={ycLabel}>Class *</label>
                    <select value={form.applying_class} onChange={(e) => handleClassChange(e.target.value)} className={ycInput}>
                      {CLASSES.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className={ycLabel}>Section</label>
                      <input value={form.section} onChange={(e) => setField('section', e.target.value)} placeholder="A" className={ycInput} />
                    </div>
                    <div>
                      <label className={ycLabel}>Session</label>
                      <input value={form.academic_session} onChange={(e) => setField('academic_session', e.target.value)} className={ycInput} />
                    </div>
                  </div>
                  <div>
                    <label className={ycLabel}>Aadhar No.</label>
                    <input placeholder="XXXX-XXXX-XXXX" value={form.aadhar_no} onChange={(e) => setField('aadhar_no', e.target.value)} className={ycInput} />
                  </div>
                  <div>
                    <label className={ycLabel}>Previous School (Optional)</label>
                    <input placeholder="Previous school name" value={form.previous_school} onChange={(e) => setField('previous_school', e.target.value)} className={ycInput} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={ycLabel}>Residential Address</label>
                    <input placeholder="House No., Street, Landmark, City, PIN" value={form.address} onChange={(e) => setField('address', e.target.value)} className={ycInput} />
                  </div>
                </div>

                {/* Passport Size Photo Uploader */}
                <div className="shrink-0 self-center sm:self-start flex flex-col items-center">
                  <span className={`${ycLabel} text-center`}>Passport Photo</span>
                  <div
                    onClick={() => photoRef.current?.click()}
                    className="w-32 h-40 rounded-xl border-2 border-dashed border-slate-300 hover:border-brand-500 bg-slate-50/70 flex flex-col items-center justify-center text-center overflow-hidden cursor-pointer transition-colors"
                  >
                    {form.photo_url ? (
                      <img src={resolveMediaUrl(form.photo_url)} alt="Student" className="w-full h-full object-cover object-top" />
                    ) : (
                      <div className="px-3 space-y-1.5">
                        <Camera className="w-6 h-6 mx-auto text-slate-400" />
                        <p className="text-xs font-semibold text-slate-700">{uploadingPhoto ? 'Uploading...' : 'Upload Photo'}</p>
                        <p className="text-[10px] text-slate-400">Passport size JPG/PNG</p>
                      </div>
                    )}
                  </div>
                  <input ref={photoRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePhotoUpload} className="hidden" />
                  {form.photo_url && (
                    <button type="button" onClick={() => setField('photo_url', '')} className="text-[11px] font-semibold text-rose-600 mt-1.5 hover:underline">
                      Remove photo
                    </button>
                  )}
                </div>
              </div>
              {renderStepFooter()}
            </section>
            )}

            {/* STEP 2: Parent / Guardian Details */}
            {step === 2 && (
            <section className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <div className="w-7 h-7 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Step 2 · Parent / Guardian Details</h2>
                  <p className="text-[11px] text-slate-500">Used on fee receipts, SMS &amp; WhatsApp reminders</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={ycLabel}>Father&apos;s Name *</label>
                  <input required placeholder="Father / Guardian full name" value={form.father_name} onChange={(e) => setField('father_name', e.target.value)} className={ycInput} />
                </div>
                <div>
                  <label className={ycLabel}>Mother&apos;s Name</label>
                  <input placeholder="Mother's full name" value={form.mother_name} onChange={(e) => setField('mother_name', e.target.value)} className={ycInput} />
                </div>
                <div>
                  <label className={ycLabel}>Father&apos;s Occupation</label>
                  <input placeholder="e.g. Business / Service / Govt." value={form.father_occupation} onChange={(e) => setField('father_occupation', e.target.value)} className={ycInput} />
                </div>
                <div>
                  <label className={ycLabel}>Parent&apos;s Mobile No. *</label>
                  <input required placeholder="10-digit mobile number" value={form.phone} onChange={(e) => setField('phone', e.target.value)} className={ycInput} />
                </div>
                <div className="sm:col-span-2">
                  <label className={ycLabel}>Parent Email *</label>
                  <input required type="email" placeholder="parent@email.com" value={form.email} onChange={(e) => setField('email', e.target.value)} className={ycInput} />
                </div>
              </div>
              {renderStepFooter()}
            </section>
            )}

            {/* STEP 3: Fee Structure & Instalment Schedule */}
            {step === 3 && (
            <section className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center">
                    <Calculator className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Step 3 · Fee Structure &amp; Instalments</h2>
                    <p className="text-[11px] text-slate-500">
                      {classFeeConfig ? 'Auto-filled from your class fee setup · fully editable' : 'No class fee setup found · enter amounts manually'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-bold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-lg">
                  Annual: {fmtMoney(totalFee)}
                </span>
              </div>

              {/* Fee Configuration status / CTA */}
              {classFeeConfig ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                  <span className="inline-flex items-center gap-2 text-[11px] font-semibold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {form.applying_class} fee structure applied · {fmtMoney(classFeeConfig.total_academic_fee ?? (
                      Number(classFeeConfig.tuition_fee || 0) + Number(classFeeConfig.practical_fee || 0) + Number(classFeeConfig.development_fee || 0)
                    ))} academic fee
                  </span>
                  <button
                    type="button"
                    onClick={goToFeeSetup}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 hover:underline"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" /> Edit Class Fee Setup
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-amber-900">
                        Fee structure not set up for {form.applying_class}
                      </p>
                      <p className="text-[10px] text-amber-800">
                        Set the class fee once and every new admission will auto-fill this breakdown.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={goToFeeSetup}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Set Up Fee Structure
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className={ycLabel}>Tuition Fee (₹)</label>
                  <input type="number" min={0} value={form.tuition_fee} onChange={(e) => setField('tuition_fee', Math.max(0, Number(e.target.value || 0)))} className={ycInput} />
                </div>
                <div>
                  <label className={ycLabel}>Practical Fee (₹)</label>
                  <input type="number" min={0} value={form.practical_fee} onChange={(e) => setField('practical_fee', Math.max(0, Number(e.target.value || 0)))} className={ycInput} />
                </div>
                <div>
                  <label className={ycLabel}>Development Fee (₹)</label>
                  <input type="number" min={0} value={form.development_fee} onChange={(e) => setField('development_fee', Math.max(0, Number(e.target.value || 0)))} className={ycInput} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 bg-slate-50 rounded-xl p-3.5 border border-slate-200/80">
                <div className="sm:col-span-2">
                  <label className={`${ycLabel} flex items-center gap-1`}>
                    <Bus className="w-3.5 h-3.5 text-brand-600" /> Bus Fee Distance Slab (1 Year)
                  </label>
                  <select value={form.bus_distance} onChange={(e) => handleBusSlabChange(e.target.value)} className={ycInput}>
                    {busSlabs.map((b) => (
                      <option key={b.label} value={b.label}>{b.label} ({fmtMoney(b.fee)})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={ycLabel}>Bus Fee (₹ / Year)</label>
                  <input type="number" min={0} value={form.bus_fee} onChange={(e) => setField('bus_fee', Math.max(0, Number(e.target.value || 0)))} className={ycInput} />
                </div>
              </div>

              {/* Live editable Instalment table */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="flex items-center justify-between px-3.5 py-2 bg-slate-50 border-b border-slate-200">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Instalment Breakdown</span>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={resplitInstalments} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-600 hover:bg-slate-50">
                      <RotateCcw className="w-3 h-3" /> Re-split Total
                    </button>
                    <button type="button" onClick={addInstalment} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-brand-700 hover:bg-brand-50">
                      + Add Instalment
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-white border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                        <th className="px-3.5 py-2.5 font-semibold">Instalment / Term</th>
                        <th className="px-3.5 py-2.5 font-semibold">Due Date</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">Fee (₹)</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">Paid (₹)</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right">Due</th>
                        <th className="px-2 py-2.5"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {instalments.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50">
                          <td className="px-3.5 py-2">
                            <input
                              value={row.duration}
                              onChange={(e) => updateInstalment(idx, { duration: e.target.value })}
                              className="w-full min-w-[150px] px-2 py-1 text-xs border border-slate-200 rounded-lg font-medium text-slate-800 focus:outline-none focus:border-brand-600"
                            />
                          </td>
                          <td className="px-3.5 py-2">
                            <input
                              type="date"
                              value={row.due_date}
                              onChange={(e) => updateInstalment(idx, { due_date: e.target.value })}
                              className="w-[135px] px-2 py-1 text-xs border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-brand-600"
                            />
                          </td>
                          <td className="px-3.5 py-2 text-right">
                            <input
                              type="number"
                              min={0}
                              value={row.fee}
                              onChange={(e) => updateInstalment(idx, { fee: Math.max(0, Number(e.target.value || 0)) })}
                              className="w-24 ml-auto px-2.5 py-1 text-xs border border-slate-200 rounded-lg text-right font-semibold text-slate-900 focus:outline-none focus:border-brand-600"
                            />
                          </td>
                          <td className="px-3.5 py-2 text-right">
                            <input
                              type="number"
                              min={0}
                              max={row.fee}
                              value={row.paid}
                              onChange={(e) => updateInstalment(idx, { paid: Math.max(0, Number(e.target.value || 0)) })}
                              className="w-24 ml-auto px-2.5 py-1 text-xs border border-slate-200 rounded-lg text-right font-semibold text-emerald-700 focus:outline-none focus:border-brand-600"
                            />
                          </td>
                          <td className="px-3.5 py-2 text-right font-semibold text-amber-700">{fmtMoney(row.due)}</td>
                          <td className="px-2 py-2 text-right">
                            <button type="button" onClick={() => removeInstalment(idx)} className="p-1 rounded-md text-rose-500 hover:bg-rose-50" title="Remove instalment">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50/90 font-bold text-slate-900">
                        <td className="px-3.5 py-2.5">Total</td>
                        <td className="px-3.5 py-2.5" />
                        <td className="px-3.5 py-2.5 text-right">{fmtMoney(instalmentTotal)}</td>
                        <td className="px-3.5 py-2.5 text-right text-emerald-700">{fmtMoney(totalPaid)}</td>
                        <td className="px-3.5 py-2.5 text-right text-rose-700">{fmtMoney(totalDue)}</td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              {renderStepFooter()}
            </section>
            )}
          </div>

          {/* RIGHT 4 COLS: STICKY YC SUMMARY & SUBMIT PANEL */}
          <div className="lg:col-span-4 lg:sticky lg:top-5 space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-xs">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Admission Summary</h3>
                  <p className="text-[11px] text-slate-500">Step {step} of 3 · live ledger</p>
                </div>
              </div>

              {/* Compact step checklist */}
              <div className="space-y-1.5">
                {STEPS.map((s) => {
                  const done = step > s.id;
                  const active = step === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => goStep(s.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                        active ? 'bg-brand-50 text-brand-700' : done ? 'bg-emerald-50 text-emerald-700' : 'text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold ${
                          done ? 'bg-emerald-600 text-white' : active ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-600'
                        }`}>
                          {done ? <Check className="w-2.5 h-2.5" /> : s.id}
                        </span>
                        {s.title}
                      </span>
                      <span className="text-[10px] font-medium opacity-70">{done ? 'Done' : active ? 'Now' : 'Pending'}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Tuition + Practical + Dev</span>
                  <span className="font-semibold text-slate-900">{fmtMoney(totalFee - Number(form.bus_fee || 0))}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Bus Transport (1 Yr)</span>
                  <span className="font-semibold text-slate-900">{fmtMoney(form.bus_fee)}</span>
                </div>
                <div className="border-t border-slate-100 pt-2 flex justify-between text-sm font-bold text-slate-900">
                  <span>Total Annual Fee</span>
                  <span>{fmtMoney(totalFee)}</span>
                </div>
                <div className="flex justify-between font-semibold text-emerald-700">
                  <span>Total Paid Amount</span>
                  <span>{fmtMoney(totalPaid)}</span>
                </div>
                <div className="flex justify-between font-semibold text-rose-700">
                  <span>Total Due Amount</span>
                  <span>{fmtMoney(totalDue)}</span>
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-3">
                <div>
                  <label className={ycLabel}>Payment Mode</label>
                  <select value={form.payment_mode} onChange={(e) => setField('payment_mode', e.target.value)} className={ycInput}>
                    <option>Cash</option>
                    <option>UPI</option>
                    <option>Bank Transfer</option>
                    <option>Card</option>
                    <option>Cheque</option>
                  </select>
                </div>

                <div>
                  <label className={ycLabel}>Application Status</label>
                  <select value={form.status} onChange={(e) => setField('status', e.target.value)} className={ycInput}>
                    {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>

                <div>
                  <label className={ycLabel}>Admission Office Notes</label>
                  <textarea
                    rows={2}
                    placeholder="Documents verified, TC received, remarks..."
                    value={form.notes}
                    onChange={(e) => setField('notes', e.target.value)}
                    className={ycInput}
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                {step < 3 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => goStep(step + 1)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-xs"
                    >
                      Continue to {STEPS[step].title}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <p className="text-[10px] text-center text-slate-400">
                      Complete all 3 steps to enrol · Reg #{form.registration_no}
                    </p>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSave(true)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50"
                    >
                      <FileCheck2 className="w-4 h-4" />
                      {saving
                        ? 'Saving...'
                        : isAlreadyEnrolled
                          ? 'Update Admission & Sync Ledger'
                          : 'Save & Enroll Student'}
                    </button>

                    {!isAlreadyEnrolled && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSave(false)}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Save Entry Only (Without Enrolling)
                      </button>
                    )}
                  </>
                )}

                <button
                  type="button"
                  onClick={() => switchMode('print')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Preview Official Print Sheet
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODE 2: OFFICIAL A4 PRINT DETAILS SHEET (EXACT SCREENSHOT LAYOUT) */}
      {/* ================================================================= */}
      {mode === 'print' && (
        <div className="admission-print-sheet bg-white border border-slate-300 shadow-sm max-w-[820px] mx-auto px-6 sm:px-10 py-8 sm:py-10 text-black font-serif">
          {/* Form Header */}
          <div className="text-center pb-3 border-b-2 border-black space-y-1">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Admission Form</h1>
            <p className="text-sm sm:text-base font-bold">{locationLine || 'School Campus'}</p>
            <p className="text-xs sm:text-sm font-bold">
              Admission opens for academic session {form.academic_session} – {meta.classes_offered}
            </p>
          </div>

          {/* SECTION 1: STUDENT DETAILS + PASSPORT PHOTO */}
          <div className="mt-5">
            <h2 className="text-center text-base font-bold mb-4">Student Details</h2>
            <div className="flex flex-col sm:flex-row gap-5 items-start justify-between">
              <div className="flex-1 min-w-0 w-full space-y-1.5 text-sm">
                {[
                  ['Registration No. :', form.registration_no || '—', true],
                  ['Date:', form.admission_date || '—', false],
                  ["Student's Full Name:", form.student_name || '—', true],
                  ['Gender:', form.gender || '—', false],
                  ['D.O.B:', form.dob || '—', false],
                  ['Class:', `${form.applying_class}${form.section ? ` (${form.section})` : ''}`, true],
                  ['Aadhar No.:', form.aadhar_no || '—', false],
                  ['Address:', form.address || '—', false],
                ].map(([label, val, bold]) => (
                  <div key={label} className="grid grid-cols-12 items-baseline gap-2">
                    <span className="col-span-5">{label}</span>
                    <span className={`col-span-7 ${bold ? 'font-bold' : ''}`}>{val}</span>
                  </div>
                ))}
              </div>

              {/* Passport Size Photo Box */}
              <div className="shrink-0 self-center sm:self-start">
                <div className="w-32 h-36 border-2 border-black flex flex-col items-center justify-center text-center overflow-hidden bg-white">
                  {form.photo_url ? (
                    <img src={resolveMediaUrl(form.photo_url)} alt="Student" className="w-full h-full object-cover object-top" />
                  ) : (
                    <div className="px-2 space-y-1 font-sans">
                      <p className="text-sm font-medium text-neutral-800">Passport size</p>
                      <p className="text-sm font-medium text-neutral-800">Photo</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: PARENT DETAILS */}
          <div className="mt-6">
            <h2 className="text-center text-base font-bold mb-3">Parent Details</h2>
            <div className="space-y-1.5 text-sm max-w-xl">
              {[
                ["Father's Name:", form.father_name || '—', true],
                ["Mother's Name:", form.mother_name || '—', false],
                ["Father's Occupation:", form.father_occupation || '—', false],
                ["Parent's Mob. No.:", form.phone || '—', true],
              ].map(([label, val, bold]) => (
                <div key={label} className="grid grid-cols-12 items-baseline gap-2">
                  <span className="col-span-5">{label}</span>
                  <span className={`col-span-7 ${bold ? 'font-bold' : ''}`}>{val}</span>
                </div>
              ))}
            </div>
          </div>

          {/* SECTION 3: FEE DETAILS */}
          <div className="mt-6">
            <h2 className="text-center text-base font-bold mb-3">Fee Details</h2>
            <div className="space-y-1.5 text-sm">
              {[
                ['Tuition Fee:', form.tuition_fee],
                ['Practical Fee:', form.practical_fee],
                ['Development Fee:', form.development_fee],
              ].map(([label, val]) => (
                <div key={label} className="grid grid-cols-12 items-baseline gap-2">
                  <span className="col-span-4">{label}</span>
                  <span className="col-span-5" />
                  <span className="col-span-3 text-right">{Number(val || 0) > 0 ? fmtMoney(val) : ''}</span>
                </div>
              ))}
              <div className="grid grid-cols-12 items-baseline gap-2">
                <span className="col-span-4">Bus Fee For 1 year:</span>
                <span className="col-span-5">{form.bus_distance}</span>
                <span className="col-span-3 text-right">{fmtMoney(form.bus_fee)}</span>
              </div>
            </div>
          </div>

          {/* SECTION 4: INSTALMENT FEE DETAILS (BORDERED BOX TABLE) */}
          <div className="mt-6 border border-black p-3 sm:p-4">
            <h3 className="text-center text-base font-bold mb-3">Instalment Fee Details:</h3>
            <table className="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="text-left">
                  <th className="py-1 pr-2 font-normal">Instalment Duration</th>
                  <th className="py-1 px-1 font-normal text-right">Instalment Fee</th>
                  <th className="py-1 px-1 font-normal text-right">Paid Fee</th>
                  <th className="py-1 pl-1 font-normal text-right">Due Instalment fee</th>
                </tr>
              </thead>
              <tbody>
                {instalments.map((row) => (
                  <tr key={row.duration}>
                    <td className="py-1 pr-2 lg:whitespace-nowrap">{row.duration}</td>
                    <td className="py-1 px-1 text-right whitespace-nowrap">{fmtMoney(row.fee)}</td>
                    <td className="py-1 px-1 text-right whitespace-nowrap">{row.paid > 0 ? fmtMoney(row.paid) : ''}</td>
                    <td className="py-1 pl-1 text-right whitespace-nowrap">{fmtMoney(row.due)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="pt-3 pr-2">Fee Details</td>
                  <td className="pt-3 px-1 text-right whitespace-nowrap">{fmtMoney(instalmentTotal)}</td>
                  <td className="pt-3 px-1 text-right whitespace-nowrap">{fmtMoney(totalPaid)}</td>
                  <td className="pt-3 pl-1 text-right whitespace-nowrap">{fmtMoney(totalDue)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* TOTALS & AUTHORIZED SIGNATURE */}
          <div className="mt-4 flex flex-col items-end space-y-1.5 text-sm">
            <div className="w-72 flex items-center justify-between font-bold">
              <span>Total Paid Amount:</span>
              <span>{fmtMoney(totalPaid)}</span>
            </div>
            <div className="w-72 flex items-center justify-between font-bold">
              <span>Total Due Amount:</span>
              <span>{fmtMoney(totalDue)}</span>
            </div>

            <div className="pt-12 w-60 text-center">
              <div className="border-t border-black pt-1.5 text-sm">Authorized Signature</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
