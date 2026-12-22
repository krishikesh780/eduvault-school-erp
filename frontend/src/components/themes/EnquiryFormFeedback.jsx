import React from 'react';
import { AlertCircle, CheckCircle2, Mail, Phone } from 'lucide-react';

export function EnquirySubmitErrorBanner({ message }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="lead-form-surface lead-form-error rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 flex items-start gap-2 text-left"
    >
      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
      <p className="text-xs text-red-900 leading-relaxed">{message}</p>
    </div>
  );
}

/**
 * Inline success state shown inside the enquiry card (replaces top-right toast).
 */
export default function EnquirySubmitSuccess({
  title = 'Enquiry received',
  message,
  note,
  primaryColor = '#059669',
  onSendAnother,
  sendAnotherLabel = 'Send another enquiry',
  hintCall = "We'll call you back soon",
  hintEmail = 'Check your inbox for confirmation',
  brandName = '',
}) {
  const secondaryNote = note;

  return (
    <div
      role="status"
      aria-live="polite"
      className="lead-form-surface bg-white rounded-xl border p-6 sm:p-8 text-center space-y-3.5 shadow-sm"
      style={{
        borderColor: `${primaryColor}40`,
        background: `linear-gradient(165deg, ${primaryColor}12 0%, #ffffff 58%)`,
      }}
    >
      <div
        className="mx-auto w-14 h-14 rounded-full flex items-center justify-center ring-4 ring-white shadow-md"
        style={{ background: `${primaryColor}20` }}
      >
        <CheckCircle2 className="w-8 h-8" style={{ color: primaryColor }} strokeWidth={2.25} />
      </div>
      <div className="space-y-1.5">
        <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900">{title}</h3>
        {message ? (
          <p className="text-sm text-slate-600 leading-relaxed max-w-md mx-auto">{message}</p>
        ) : null}
        {secondaryNote ? <p className="text-xs text-slate-500 max-w-sm mx-auto">{secondaryNote}</p> : null}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-1">
        <span className="inline-flex items-center gap-1">
          <Phone className="w-3 h-3 opacity-70" />
          {hintCall}
        </span>
        <span className="inline-flex items-center gap-1">
          <Mail className="w-3 h-3 opacity-70" />
          {hintEmail}
        </span>
      </div>
      {onSendAnother ? (
        <button
          type="button"
          onClick={onSendAnother}
          className="mt-2 text-xs font-bold underline underline-offset-2 hover:opacity-80"
          style={{ color: primaryColor }}
        >
          {sendAnotherLabel}
        </button>
      ) : null}
    </div>
  );
}