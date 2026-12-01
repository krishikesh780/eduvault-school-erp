import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Save, Users, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../api/client';

const STATUS_OPTIONS = [
  { id: 'present', label: 'P', color: 'bg-emerald-600 text-white border-emerald-600' },
  { id: 'absent', label: 'A', color: 'bg-rose-600 text-white border-rose-600' },
  { id: 'late', label: 'L', color: 'bg-amber-500 text-white border-amber-500' },
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function AttendancePage() {
  const [date, setDate] = useState(today());
  const [className, setClassName] = useState('all');
  const [rows, setRows] = useState([]);
  const [classes, setClasses] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function load(nextDate = date, nextClass = className) {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ date: nextDate });
      if (nextClass && nextClass !== 'all') qs.set('class_name', nextClass);
      const res = await apiFetch(`/attendance?${qs.toString()}`);
      setRows(res.items || res.rows || []);
      setClasses(res.classes || []);
      setSummary(res.summary || null);
    } catch (err) {
      toast.error(err.message || 'Could not load attendance');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(date, className);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, className]);

  function setStatus(studentId, status) {
    setRows((prev) => prev.map((r) => (r.student_id === studentId ? { ...r, status } : r)));
  }

  function markAll(status) {
    setRows((prev) => prev.map((r) => ({ ...r, status })));
  }

  async function handleSave() {
    if (!rows.length) return;
    setSaving(true);
    try {
      const entries = rows.map((r) => ({
        student_id: r.student_id,
        status: r.status || 'present',
        remark: r.remark || '',
      }));
      await apiFetch('/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({ date, entries }),
      });
      toast.success(`Attendance saved for ${entries.length} students`);
      load();
    } catch (err) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  const counts = rows.reduce(
    (acc, r) => {
      const st = r.status || 'present';
      acc[st] = (acc[st] || 0) + 1;
      return acc;
    },
    { present: 0, absent: 0, late: 0 }
  );

  return (
    <div className="p-5 max-w-5xl mx-auto space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-brand-600" /> Daily Attendance
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Class-wise register — mark present, absent or late and save in one click.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || loading || !rows.length}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving…' : 'Save Attendance'}
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Date</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 bg-white"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-600">Class</span>
            <select
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              className="mt-1 px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 bg-white"
            >
              <option value="all">All classes</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={() => markAll('present')}
              className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-semibold hover:bg-emerald-100"
            >
              All Present
            </button>
            <button
              type="button"
              onClick={() => markAll('absent')}
              className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold hover:bg-rose-100"
            >
              All Absent
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'Present', value: counts.present || 0, tone: 'text-emerald-700 bg-emerald-50' },
            { label: 'Absent', value: counts.absent || 0, tone: 'text-rose-700 bg-rose-50' },
            { label: 'Late', value: counts.late || 0, tone: 'text-amber-700 bg-amber-50' },
          ].map((s) => (
            <div key={s.label} className={`rounded-xl px-3 py-2 ${s.tone}`}>
              <div className="text-[10px] font-bold uppercase tracking-wide opacity-70">{s.label}</div>
              <div className="text-lg font-bold leading-tight">{s.value}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wide text-slate-400">
          <div className="col-span-5">Student</div>
          <div className="col-span-2">Class</div>
          <div className="col-span-2">Roll</div>
          <div className="col-span-3 text-right">Status</div>
        </div>
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading students…
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            <Users className="w-6 h-6 mx-auto text-slate-300 mb-2" />
            No active students found for this class.
          </div>
        ) : (
          rows.map((r) => (
            <div
              key={r.student_id}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 px-4 py-2.5 border-b border-slate-50 last:border-0 items-center"
            >
              <div className="sm:col-span-5 min-w-0">
                <div className="text-xs font-bold text-slate-900 truncate">{r.student_name}</div>
                <div className="text-[10px] text-slate-500 truncate">
                  {r.admission_no} · {r.parent_name || 'Parent'}
                </div>
              </div>
              <div className="sm:col-span-2 text-[11px] text-slate-600">{r.class_name}</div>
              <div className="sm:col-span-2 text-[11px] text-slate-600">{r.roll_no || '—'}</div>
              <div className="sm:col-span-3 flex items-center justify-end gap-1">
                {STATUS_OPTIONS.map((opt) => {
                  const active = (r.status || 'present') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStatus(r.student_id, opt.id)}
                      className={`w-7 h-7 rounded-lg border text-[11px] font-bold transition ${
                        active ? opt.color : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {summary && (
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <XCircle className="w-3.5 h-3.5" />
          {Math.max((summary.total || 0) - (summary.unmarked || 0), 0)} of {summary.total ?? rows.length}{' '}
          marked for {date}
        </div>
      )}
    </div>
  );
}
