import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  Calculator,
  CheckCircle2,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';
import { SkeletonPanel } from './ui/Loading';

const CLASSES = [
  'Nursery', 'LKG', 'UKG',
  'Class I', 'Class II', 'Class III', 'Class IV', 'Class V',
  'Class VI', 'Class VII', 'Class VIII', 'Class IX', 'Class X',
  'Class XI (Science)', 'Class XI (Commerce)', 'Class XI (Humanities)', 'Class XII',
];

const DEFAULT_BUS_SLABS = [
  { label: 'No Bus', fee: 0 },
  { label: 'Within 0km–5km Distance', fee: 3000 },
  { label: 'Within 6km–10km Distance', fee: 4500 },
  { label: 'Within 11km–15km Distance', fee: 6000 },
  { label: 'Above 15km Distance', fee: 7500 },
];

const DEFAULT_INSTALMENTS = [
  { label: '1st Instalment', percentage: 40, due_date: '2026-07-30' },
  { label: '2nd Instalment', percentage: 30, due_date: '2026-11-30' },
  { label: '3rd Instalment', percentage: 30, due_date: '2027-03-31' },
];

function fmt(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

function blankConfig(cls) {
  return {
    class_name: cls,
    tuition_fee: 0,
    practical_fee: 0,
    development_fee: 0,
    bus_slabs: DEFAULT_BUS_SLABS.map((b) => ({ ...b })),
    instalments: DEFAULT_INSTALMENTS.map((i) => ({ ...i })),
  };
}

export default function FeeConfigPanel({ initialClass = '' }) {
  const [list, setList] = useState([]);
  const [selectedClass, setSelectedClass] = useState('Class I');
  const [form, setForm] = useState(() => blankConfig('Class I'));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function load(keepClass = null) {
    setLoading(true);
    try {
      const res = await apiFetch('/fees/config');
      const configs = res.configs || [];
      setList(configs);
      const cls = keepClass || initialClass || configs[0]?.class_name || 'Class I';
      setSelectedClass(cls);
      const existing = configs.find((c) => c.class_name === cls);
      if (existing) {
        setForm({
          class_name: existing.class_name,
          tuition_fee: existing.tuition_fee,
          practical_fee: existing.practical_fee,
          development_fee: existing.development_fee,
          bus_slabs: (existing.bus_slabs && existing.bus_slabs.length ? existing.bus_slabs : DEFAULT_BUS_SLABS).map((b) => ({ ...b })),
          instalments: (existing.instalments && existing.instalments.length ? existing.instalments : DEFAULT_INSTALMENTS).map((i) => ({ ...i })),
        });
      } else {
        setForm(blankConfig(cls));
      }
    } catch {
      toast.error('Failed to load fee configuration');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  function selectClass(cls) {
    setSelectedClass(cls);
    const existing = list.find((c) => c.class_name === cls);
    if (existing) {
      setForm({
        class_name: existing.class_name,
        tuition_fee: existing.tuition_fee,
        practical_fee: existing.practical_fee,
        development_fee: existing.development_fee,
        bus_slabs: (existing.bus_slabs && existing.bus_slabs.length ? existing.bus_slabs : DEFAULT_BUS_SLABS).map((b) => ({ ...b })),
        instalments: (existing.instalments && existing.instalments.length ? existing.instalments : DEFAULT_INSTALMENTS).map((i) => ({ ...i })),
      });
    } else {
      setForm(blankConfig(cls));
    }
  }

  function setField(key, val) {
    setForm((p) => ({ ...p, [key]: val }));
  }

  function updateSlab(idx, patch) {
    setForm((p) => {
      const slabs = (p.bus_slabs || []).map((b) => ({ ...b }));
      slabs[idx] = { ...slabs[idx], ...patch };
      return { ...p, bus_slabs: slabs };
    });
  }

  function addSlab() {
    setForm((p) => ({ ...p, bus_slabs: [...(p.bus_slabs || []), { label: '', fee: 0 }] }));
  }

  function removeSlab(idx) {
    setForm((p) => ({ ...p, bus_slabs: (p.bus_slabs || []).filter((_, i) => i !== idx) }));
  }

  function updateInst(idx, patch) {
    setForm((p) => {
      const inst = (p.instalments || []).map((x) => ({ ...x }));
      inst[idx] = { ...inst[idx], ...patch };
      return { ...p, instalments: inst };
    });
  }

  function addInst() {
    const n = (form.instalments || []).length + 1;
    setForm((p) => ({ ...p, instalments: [...(p.instalments || []), { label: `${n}th Instalment`, percentage: 0, due_date: '' }] }));
  }

  function removeInst(idx) {
    setForm((p) => ({ ...p, instalments: (p.instalments || []).filter((_, i) => i !== idx) }));
  }

  async function saveConfig() {
    if (!form.class_name) { toast.error('Select a class'); return; }
    if ((form.instalments || []).length === 0) { toast.error('Add at least one instalment'); return; }
    setBusy(true);
    try {
      await apiFetch('/fees/config', {
        method: 'PUT',
        body: JSON.stringify({
          class_name: form.class_name,
          tuition_fee: Number(form.tuition_fee || 0),
          practical_fee: Number(form.practical_fee || 0),
          development_fee: Number(form.development_fee || 0),
          bus_slabs: (form.bus_slabs || []).map((b) => ({ label: b.label, fee: Number(b.fee || 0) })),
          instalments: (form.instalments || []).map((i) => ({ label: i.label, percentage: Number(i.percentage || 0), due_date: i.due_date })),
        }),
      });
      toast.success(`Fee structure saved for ${form.class_name}`);
      await load(form.class_name);
    } catch (err) {
      toast.error(err.message || 'Could not save fee configuration');
    } finally {
      setBusy(false);
    }
  }

  async function deleteConfig() {
    if (!list.some((c) => c.class_name === form.class_name)) return;
    setBusy(true);
    try {
      await apiFetch(`/fees/config/${encodeURIComponent(form.class_name)}`, { method: 'DELETE' });
      toast.success(`Fee structure removed for ${form.class_name}`);
      await load();
    } catch (err) {
      toast.error(err.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  const academicTotal = useMemo(() => (
    Number(form.tuition_fee || 0) + Number(form.practical_fee || 0) + Number(form.development_fee || 0)
  ), [form.tuition_fee, form.practical_fee, form.development_fee]);

  const pctTotal = useMemo(() => (form.instalments || []).reduce((s, i) => s + Number(i.percentage || 0), 0), [form.instalments]);
  const isConfigured = list.some((c) => c.class_name === form.class_name);
  const inputCls = 'w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-brand-600 bg-white';
  const labelCls = 'block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1';

  if (loading) {
    return (
      <div className="grid gap-5 lg:grid-cols-12">
        <SkeletonPanel lines={6} className="lg:col-span-7" />
        <SkeletonPanel lines={8} className="lg:col-span-5" />
      </div>
    );
  }

  return (
    <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* LEFT: CLASS LIST */}
      <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200/90 p-4">
        <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
          <SlidersHorizontal className="w-4 h-4 text-brand-600" />
          <h3 className="text-sm font-bold text-slate-900">Configured Classes</h3>
        </div>
        <div className="mt-3 space-y-1 max-h-[60vh] overflow-y-auto pr-1">
          {CLASSES.map((cls) => {
            const cfg = list.find((c) => c.class_name === cls);
            return (
              <button
                key={cls}
                type="button"
                onClick={() => selectClass(cls)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  selectedClass === cls ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{cls}</span>
                {cfg ? (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${selectedClass === cls ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-700'}`}>
                    ₹{(cfg.tuition_fee + cfg.practical_fee + cfg.development_fee).toLocaleString('en-IN')}
                  </span>
                ) : (
                  <span className={`text-[10px] ${selectedClass === cls ? 'text-white/70' : 'text-slate-400'}`}>Not set</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* RIGHT: EDITOR */}
      <div className="lg:col-span-9 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center">
                <Calculator className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Fee Structure Setup — {form.class_name}</h2>
                <p className="text-[11px] text-slate-500">Base fees + bus slabs + instalment breakdown (auto-fills during admission entry)</p>
              </div>
            </div>
            {isConfigured && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" /> Configured
              </span>
            )}
          </div>

          {/* Base Fees */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className={labelCls}>Tuition Fee (₹/Year)</label>
              <input type="number" min={0} value={form.tuition_fee} onChange={(e) => setField('tuition_fee', Math.max(0, Number(e.target.value || 0)))} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Practical Fee (₹/Year)</label>
              <input type="number" min={0} value={form.practical_fee} onChange={(e) => setField('practical_fee', Math.max(0, Number(e.target.value || 0)))} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Development Fee (₹/Year)</label>
              <input type="number" min={0} value={form.development_fee} onChange={(e) => setField('development_fee', Math.max(0, Number(e.target.value || 0)))} className={inputCls} />
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200/80">
            <span>Academic Total (Tuition + Practical + Development):</span>
            <span className="font-bold text-slate-900">{fmt(academicTotal)}</span>
            <span className="text-[11px] text-slate-400 ml-auto">Bus fee is added per slab at admission &amp; split across instalments.</span>
          </div>

          {/* Bus Slabs */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1">
                <Bus className="w-3.5 h-3.5 text-brand-600" /> Bus Fee Distance Slabs (₹/Year)
              </label>
              <button type="button" onClick={addSlab} className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-brand-700 hover:bg-brand-50">
                <Plus className="w-3 h-3" /> Add Slab
              </button>
            </div>
            <div className="space-y-2">
              {(form.bus_slabs || []).map((b, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input value={b.label} onChange={(e) => updateSlab(idx, { label: e.target.value })} placeholder="Distance slab label" className={`${inputCls} flex-1`} />
                  <input type="number" min={0} value={b.fee} onChange={(e) => updateSlab(idx, { fee: Math.max(0, Number(e.target.value || 0)) })} className={`${inputCls} w-28 text-right`} />
                  <button type="button" onClick={() => removeSlab(idx)} className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          </div>

          {/* Instalment Breakdown */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Instalment Breakdown (Parts / Terms)</label>
              <button type="button" onClick={addInst} className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-brand-700 hover:bg-brand-50">
                <Plus className="w-3 h-3" /> Add Instalment
              </button>
            </div>
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2 text-left font-semibold">Instalment / Term</th>
                    <th className="px-3 py-2 text-right font-semibold w-20">% Share</th>
                    <th className="px-3 py-2 text-right font-semibold w-32">Amount</th>
                    <th className="px-3 py-2 text-left font-semibold w-40">Due Date</th>
                    <th className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(form.instalments || []).map((ins, idx) => {
                    const amt = Math.floor(academicTotal * Number(ins.percentage || 0) / 100);
                    return (
                      <tr key={idx} className="hover:bg-slate-50/50">
                        <td className="px-3 py-2">
                          <input value={ins.label} onChange={(e) => updateInst(idx, { label: e.target.value })} placeholder={`${idx + 1}st Instalment`} className={`${inputCls} min-w-[140px]`} />
                        </td>
                        <td className="px-3 py-2">
                          <input type="number" min={0} max={100} value={ins.percentage} onChange={(e) => updateInst(idx, { percentage: Math.max(0, Math.min(100, Number(e.target.value || 0))) })} className={`${inputCls} w-16 ml-auto text-right`} />
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-slate-700">{fmt(amt)}</td>
                        <td className="px-3 py-2">
                          <input type="date" value={ins.due_date} onChange={(e) => updateInst(idx, { due_date: e.target.value })} className={`${inputCls} w-36`} />
                        </td>
                        <td className="px-2 py-2 text-right">
                          <button type="button" onClick={() => removeInst(idx)} className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50"><Trash2 className="w-3.5 h-3.5" /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-2 mt-2 text-[11px]">
              <span className={`inline-flex items-center gap-1 font-semibold ${pctTotal === 100 ? 'text-emerald-700' : 'text-amber-700'}`}>
                {pctTotal === 100 ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                Total Share: {pctTotal}%
              </span>
              {pctTotal !== 100 && <span className="text-slate-400">(sum to 100% for an even split)</span>}
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
            {isConfigured && (
              <button type="button" onClick={deleteConfig} disabled={busy} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-semibold hover:bg-rose-50 disabled:opacity-50">
                <Trash2 className="w-3.5 h-3.5" /> Remove Config
              </button>
            )}
            <button type="button" onClick={saveConfig} disabled={busy} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 disabled:opacity-50 shadow-xs">
              <Save className="w-3.5 h-3.5" /> {busy ? 'Saving...' : 'Save Fee Structure'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
