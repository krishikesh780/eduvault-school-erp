// Shared social profile links shown on every public school theme.
import React from 'react';

const ITEMS = [
  { key: 'facebook', label: 'Facebook', icon: 'M13.5 9H15V6.5h-1.9C10.6 6.5 10 8 10 9.6V11H8v2.5h2V20h2.8v-6.5h2l.3-2.5h-2.3V9.9c0-.5.2-.9.7-.9z' },
  { key: 'instagram', label: 'Instagram', icon: 'M8 3h8a5 5 0 015 5v8a5 5 0 01-5 5H8a5 5 0 01-5-5V8a5 5 0 015-5zm4 5.5A3.5 3.5 0 1015.5 12 3.5 3.5 0 0012 8.5zM17.8 6a1 1 0 100 2 1 1 0 000-2z' },
  { key: 'youtube', label: 'YouTube', icon: 'M21.6 7.2a2.5 2.5 0 00-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 002.4 7.2 26 26 0 002 12a26 26 0 00.4 4.8 2.5 2.5 0 001.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 001.8-1.8A26 26 0 0022 12a26 26 0 00-.4-4.8zM10 15V9l5 3z' },
  { key: 'linkedin', label: 'LinkedIn', icon: 'M6.94 5a2 2 0 11-4 0 2 2 0 014 0zM3.2 8.5h3.5V21H3.2zM9.5 8.5h3.35v1.7h.05a3.68 3.68 0 013.3-1.8c3.53 0 4.18 2.32 4.18 5.34V21h-3.5v-5.6c0-1.34-.02-3.06-1.86-3.06-1.87 0-2.16 1.46-2.16 2.96V21H9.5z' },
  { key: 'twitter', label: 'Twitter / X', icon: 'M17.5 3h3.2l-7 8 8.2 10h-6.4l-5-6.1L4.6 21H1.4l7.5-8.6L1 3h6.6l4.5 5.6zM16.3 19.1h1.8L7.1 4.8H5.2z' },
  { key: 'whatsapp', label: 'WhatsApp', icon: 'M12 2a10 10 0 00-8.5 15.2L2 22l4.9-1.4A10 10 0 1012 2zm5.1 14.1c-.2.6-1.2 1.2-1.7 1.2-.5.1-1 .1-1.7-.1a12 12 0 01-4.4-2.8 10 10 0 01-2-3.2c-.2-.7-.1-1.3.2-1.7l.6-.7c.2-.2.4-.2.6 0l1.2 1.6c.1.2.1.4 0 .6l-.5.6c-.1.2-.2.4 0 .6a7 7 0 002.9 2.4c.2.1.4 0 .5-.1l.7-.8c.1-.2.3-.2.5-.1l1.6.9c.2.1.2.3.1.6z' },
];

export default function SocialLinks({ w, className = '', style = {} }) {
  const social = w?.social || {};
  const links = ITEMS.map((i) => ({ ...i, href: social[i.key] || (i.key === 'facebook' ? w?.facebook_url : '') || '' })).filter(
    (i) => i.href
  );
  if (!links.length) return null;
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {links.map((i) => (
        <a
          key={i.key}
          href={i.href}
          target="_blank"
          rel="noreferrer"
          aria-label={i.label}
          title={i.label}
          className="w-8 h-8 rounded-full border flex items-center justify-center hover:opacity-80"
          style={style}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
            <path d={i.icon} />
          </svg>
        </a>
      ))}
    </div>
  );
}
