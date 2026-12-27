import React from 'react';
import { Send, ShieldCheck } from 'lucide-react';
import EnquirySubmitSuccess, { EnquirySubmitErrorBanner } from './EnquiryFormFeedback';
import { enquiryFieldAttrs, sanitizePhoneInput } from '../../lib/enquiryFormValidation';
import { inquiryPlaceholder, requiredMark } from '../../lib/themeControls';

/**
 * Contact / consultation lead form — same inbox + email flow as admission enquiry.
 */
export default function ContactLeadForm({
  formId = 'contact-form',
  contact,
  setContact,
  onSubmit,
  sending = false,
  done = false,
  doneMessage = '',
  formError = '',
  onReset,
  primaryColor = '#1e3a8a',
  brandName = '',
  title = 'Send us a message',
  subtitle = 'Share your details and our team will get back to you shortly.',
  successTitle = 'Message received',
  successNote = 'Our team will review your request and respond as soon as possible.',
  sendAnotherLabel = 'Send another message',
  hintCall = 'Expect a call from our desk soon',
  hintEmail = 'A confirmation email is on its way',
  trustLine = 'We respect your privacy. Your details are only used to respond to this request.',
  t,
  controls,
  compact = false,
  isSample = false,
  embedded = false,
  radius = '0.75rem',
  bookingSlots = false,
  leadFields = [],
}) {
  const fields = Array.isArray(leadFields) ? leadFields.filter((row) => row && row.name) : [];
  const label = (key, fallback) => (t && controls ? t(controls, key, fallback) : fallback);
  const field =
    'w-full px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-300/80 caret-slate-900';

  if (done) {
    return (
      <FormShell id={formId} embedded={embedded} radius={radius}>
        <EnquirySubmitSuccess
          title={successTitle}
          message={doneMessage}
          note={successNote}
          primaryColor={primaryColor}
          onSendAnother={onReset}
          sendAnotherLabel={sendAnotherLabel}
          hintCall={hintCall}
          hintEmail={hintEmail}
          brandName={brandName}
        />
      </FormShell>
    );
  }

  return (
    <div id={formId} className={`scroll-mt-24 w-full ${embedded ? 'text-slate-900' : ''}`}>
      <FormShell embedded={embedded} radius={radius}>
        <form noValidate onSubmit={onSubmit} className={`space-y-3.5 ${compact ? '' : 'sm:space-y-4'}`}>
          {!compact && (title || subtitle) ? (
            <div className="space-y-1 pb-1 border-b border-slate-100">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight">{title}</h3>
              {subtitle ? <p className="text-xs text-slate-500 leading-relaxed">{subtitle}</p> : null}
            </div>
          ) : null}

          <EnquirySubmitErrorBanner message={formError} />

          <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                {label('form_name', 'Your name *')}
              </span>
              <input
                {...enquiryFieldAttrs.name}
                value={contact?.name || ''}
                onChange={(e) => setContact?.({ ...contact, name: e.target.value })}
                className={field}
                disabled={isSample}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                {label('form_phone', 'Phone number *')}
              </span>
              <input
                {...enquiryFieldAttrs.phone}
                value={contact?.phone || ''}
                onChange={(e) =>
                  setContact?.({ ...contact, phone: sanitizePhoneInput(e.target.value) })
                }
                className={field}
                disabled={isSample}
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
              {requiredMark(label('form_email', 'Email'))}
            </span>
            <input
              {...enquiryFieldAttrs.email}
              value={contact?.email || ''}
              onChange={(e) => setContact?.({ ...contact, email: e.target.value })}
              className={field}
              disabled={isSample}
            />
          </label>

          {bookingSlots ? (
            <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                  {label('form_preferred_date', 'Preferred date *')}
                </span>
                <input
                  type="date"
                  required
                  value={contact?.preferred_date || ''}
                  onChange={(e) => setContact?.({ ...contact, preferred_date: e.target.value })}
                  className={field}
                  disabled={isSample}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                  {label('form_preferred_slot', 'Preferred time slot *')}
                </span>
                <select
                  required
                  value={contact?.preferred_slot || ''}
                  onChange={(e) => setContact?.({ ...contact, preferred_slot: e.target.value })}
                  className={field}
                  disabled={isSample}
                >
                  <option value="">{label('form_slot_placeholder', 'Choose a slot')}</option>
                  <option value="Morning">{label('form_slot_morning', 'Morning')}</option>
                  <option value="Afternoon">{label('form_slot_afternoon', 'Afternoon')}</option>
                  <option value="Evening">{label('form_slot_evening', 'Evening')}</option>
                </select>
              </label>
            </div>
          ) : null}

          {fields.length ? (
            <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
              {fields.map((row) => (
                <label key={row.name} className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                    {requiredMark(row.label || row.name)}
                  </span>
                  {row.type === 'select' ? (
                    <select
                      required
                      value={contact?.[row.name] || ''}
                      onChange={(e) => setContact?.({ ...contact, [row.name]: e.target.value })}
                      className={field}
                      disabled={isSample}
                    >
                      <option value="">Choose</option>
                      {(row.options || []).map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={row.type === 'date' ? 'date' : 'text'}
                      required
                      value={contact?.[row.name] || ''}
                      onChange={(e) => setContact?.({ ...contact, [row.name]: e.target.value })}
                      className={field}
                      disabled={isSample}
                    />
                  )}
                </label>
              ))}
            </div>
          ) : null}

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
              {fields.length ? label('form_inquiry', 'How can we help?') : requiredMark(label('form_inquiry', 'How can we help?'))}
            </span>
            <textarea
              {...(fields.length ? { maxLength: enquiryFieldAttrs.message.maxLength } : enquiryFieldAttrs.message)}
              rows={compact ? 3 : 4}
              value={contact?.message || ''}
              onChange={(e) => setContact?.({ ...contact, message: e.target.value })}
              placeholder={requiredMark(
                controls ? inquiryPlaceholder(controls) : label('form_inquiry_placeholder', inquiryPlaceholder({ category: 'school', texts: {} })),
              )}
              className={`${field} resize-y min-h-[88px]`}
              disabled={isSample}
            />
          </label>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={sending || isSample}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-white rounded-lg shadow-sm disabled:opacity-55 transition-opacity"
              style={{ backgroundColor: primaryColor }}
            >
              <Send className="w-4 h-4" />
              {sending
                ? label('btn_sending', 'Sending…')
                : label('btn_submit_contact', label('btn_submit_inquiry', 'Submit request'))}
            </button>
            <p className="flex items-start gap-1.5 text-[10px] text-slate-500 sm:flex-1 leading-relaxed">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
              {trustLine}
            </p>
          </div>

          {isSample ? (
            <p className="text-[10px] text-slate-400 text-center">{label('demo_form_note', 'Demo preview — form submission is disabled.')}</p>
          ) : null}
        </form>
      </FormShell>
    </div>
  );
}

function FormShell({ id, children, embedded = false, radius = '0.75rem' }) {
  if (embedded) {
    return (
      <div
        id={id}
        className="lead-form-surface w-full bg-white p-5 sm:p-6 border border-slate-200/80 text-slate-900 shadow-sm"
        style={{ borderRadius: radius }}
      >
        {children}
      </div>
    );
  }
  return (
    <div
      id={id}
      className="lead-form-surface w-full rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-7 text-slate-900 shadow-[0_8px_30px_rgba(15,23,42,0.06)]"
    >
      {children}
    </div>
  );
}