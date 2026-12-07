// Minimal, safe rich text for inline-edited copy.
// Only the tags the toolbar can produce survive; everything else is dropped,
// so a stored value can never inject markup into a public theme page.

const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'SPAN', 'DIV', 'P']);

export function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeStyle(raw) {
  const out = [];
  String(raw || '')
    .split(';')
    .forEach((part) => {
      const [name, ...rest] = part.split(':');
      const key = String(name || '').trim().toLowerCase();
      const value = rest.join(':').trim();
      if (!key || !value) return;
      if (key === 'color' && /^#[0-9a-f]{6}$/i.test(value)) out.push(`color:${value.toLowerCase()}`);
      else if (key === 'font-size' && /^\d{1,2}(\.\d+)?px$/.test(value)) out.push(`font-size:${value}`);
      else if (key === 'font-weight' && /^(400|700)$/.test(value)) out.push(`font-weight:${value}`);
      else if (key === 'font-style' && /^(normal|italic)$/.test(value)) out.push(`font-style:${value}`);
      else if (key === 'text-decoration' && /^(none|underline)$/.test(value)) out.push(`text-decoration:${value}`);
    });
  return out.join(';');
}

/** Whitelist-clean a stored rich value; returns '' when nothing survives. */
export function sanitizeRichHtml(html) {
  const src = String(html == null ? '' : html);
  if (!src.trim()) return '';
  let out;
  if (typeof document === 'undefined') {
    // SSR / build time: keep it text-only.
    out = escapeHtml(src.replace(/<[^>]*>/g, ''));
  } else {
    const doc = new DOMParser().parseFromString(`<div id="r">${src}</div>`, 'text/html');
    const root = doc.getElementById('r');
    const walk = (node) => {
      [...node.childNodes].forEach((child) => {
        if (child.nodeType === 3) return;
        if (child.nodeType !== 1) {
          child.remove();
          return;
        }
        walk(child);
        if (!ALLOWED.has(child.tagName)) {
          child.replaceWith(...child.childNodes);
          return;
        }
        [...child.attributes].forEach((attr) => {
          if (attr.name !== 'style') child.removeAttribute(attr.name);
        });
        if (child.hasAttribute && child.hasAttribute('style')) {
          const clean = safeStyle(child.getAttribute('style'));
          if (clean) child.setAttribute('style', clean);
          else child.removeAttribute('style');
        }
        if (child.tagName === 'SPAN' && !child.attributes.length) {
          child.replaceWith(...child.childNodes);
        }
      });
    };
    walk(root);
    out = root.innerHTML;
  }
  // A format with no text at all is not worth storing.
  if (!out.replace(/<[^>]*>/g, '').trim()) return '';
  return out;
}

/** Rich value → the plain text every theme/search/dashboard already reads. */
export function htmlToText(html) {
  const src = String(html == null ? '' : html);
  if (!src.includes('<')) return src;
  if (typeof document === 'undefined') return src.replace(/<[^>]*>/g, '');
  const doc = new DOMParser().parseFromString(`<div id="r">${src}</div>`, 'text/html');
  const root = doc.getElementById('r');
  root.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return (root.textContent || '').trim();
}
