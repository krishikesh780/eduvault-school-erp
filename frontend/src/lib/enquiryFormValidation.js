/** Shared rules for public website enquiry / consultation forms. */

export const ENQUIRY_LIMITS = {
  nameMin: 2,
  nameMax: 140,
  phoneMax: 20,
  phoneDigitsMin: 10,
  phoneDigitsMax: 15,
  emailMax: 160,
  messageMin: 10,
  messageMax: 5000,
};

export function phoneDigitCount(phone) {
  return String(phone || '').replace(/\D/g, '').length;
}

/** Trim pasted noise; keep + prefix and digit groups for display. */
export function sanitizePhoneInput(raw) {
  const s = String(raw || '');
  const hasPlus = s.trimStart().startsWith('+');
  const digits = s.replace(/\D/g, '').slice(0, ENQUIRY_LIMITS.phoneDigitsMax);
  if (!digits) return hasPlus ? '+' : '';
  return hasPlus ? `+${digits}` : digits;
}

/**
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function validateEnquiryLead({ name, phone, email, message }) {
  const n = String(name || '').trim();
  const p = String(phone || '').trim();
  const e = String(email || '').trim();
  const m = String(message || '').trim();
  const { nameMin, nameMax, phoneDigitsMin, phoneDigitsMax, emailMax, messageMin, messageMax } = ENQUIRY_LIMITS;

  if (n.length < nameMin) {
    return { ok: false, error: `Please enter your name (at least ${nameMin} characters).` };
  }
  if (n.length > nameMax) {
    return { ok: false, error: `Name is too long (max ${nameMax} characters).` };
  }
  if (!p) {
    return { ok: false, error: 'Please enter your phone number.' };
  }
  const digits = phoneDigitCount(p);
  if (digits < phoneDigitsMin || digits > phoneDigitsMax) {
    const extra =
      digits > phoneDigitsMax
        ? ` (${digits} digits — max ${phoneDigitsMax})`
        : digits > 0
          ? ` (${digits} digits — need at least ${phoneDigitsMin})`
          : '';
    return {
      ok: false,
      error: `Enter a valid phone number (${phoneDigitsMin}–${phoneDigitsMax} digits).${extra}`,
    };
  }
  if (!e) {
    return { ok: false, error: 'Please enter your email address.' };
  }
  if (e.length > emailMax) {
    return { ok: false, error: 'Email address is too long.' };
  }
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(e);
  if (!emailOk) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (m.length < messageMin) {
    return {
      ok: false,
      error: `Please describe your inquiry (at least ${messageMin} characters).`,
    };
  }
  if (m.length > messageMax) {
    return { ok: false, error: `Message is too long (max ${messageMax} characters).` };
  }
  return { ok: true };
}

/** Append theme lead fields (and booking slots) so the inbox message carries the choices. */
export function composeLeadMessage(contact, { leadFields = [], bookingSlots = false } = {}) {
  const parts = [];
  const note = String(contact?.message || '').trim();
  if (note) parts.push(note);
  if (bookingSlots) {
    const date = String(contact?.preferred_date || '').trim();
    const slot = String(contact?.preferred_slot || '').trim();
    if (date || slot) parts.push(`Preferred date: ${date} · Preferred slot: ${slot}`);
  }
  for (const field of leadFields || []) {
    const name = String(field?.name || '').trim();
    const label = String(field?.label || name).trim();
    const value = String(contact?.[name] || '').trim();
    if (name && value) parts.push(`${label}: ${value}`);
  }
  let message = parts.join('\n').trim();
  if (message.length < ENQUIRY_LIMITS.messageMin) {
    const built = (leadFields || [])
      .map((field) => {
        const name = String(field?.name || '').trim();
        const label = String(field?.label || name).trim();
        const value = String(contact?.[name] || '').trim();
        return name && value ? `${label}: ${value}` : '';
      })
      .filter(Boolean)
      .join(' · ');
    if (built) message = built;
  }
  return message;
}

export function missingLeadField(contact, leadFields = []) {
  for (const field of leadFields || []) {
    const name = String(field?.name || '').trim();
    if (!name) continue;
    if (!String(contact?.[name] || '').trim()) {
      return `Please choose ${String(field?.label || name).toLowerCase()}.`;
    }
  }
  return '';
}

export const enquiryFieldAttrs = {
  name: {
    required: true,
    minLength: ENQUIRY_LIMITS.nameMin,
    maxLength: ENQUIRY_LIMITS.nameMax,
    autoComplete: 'name',
  },
  phone: {
    required: true,
    type: 'tel',
    inputMode: 'tel',
    maxLength: ENQUIRY_LIMITS.phoneMax,
    autoComplete: 'tel',
  },
  email: {
    required: true,
    type: 'email',
    inputMode: 'email',
    maxLength: ENQUIRY_LIMITS.emailMax,
    autoComplete: 'email',
  },
  message: {
    required: true,
    minLength: ENQUIRY_LIMITS.messageMin,
    maxLength: ENQUIRY_LIMITS.messageMax,
  },
};