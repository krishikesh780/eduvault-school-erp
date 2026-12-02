// Shared social profile links shown on every public school theme.
import React from 'react';

const ITEMS = [
  { key: 'facebook', label: 'Facebook', icon: 'M13.5 9H15V6.5h-1.9C10.6 6.5 10 8 10 9.6V11H8v2.5h2V20h2.8v-6.5h2l.3-2.5h-2.3V9.9c0-.5.2-.9.7-.9z' },
  { key: 'instagram', label: 'Instagram', icon: 'M8 3h8a5 5 0 015 5v8a5 5 0 01-5 5H8a5 5 0 01-5-5V8a5 5 0 015-5zm4 5.5A3.5 3.5 0 1015.5 12 3.5 3.5 0 0012 8.5zM17.8 6a1 1 0 100 2 1 1 0 000-2z' },
  { key: 'youtube', label: 'YouTube', icon: 'M21.6 7.2a2.5 2.5 0 00-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 002.4 7.2 26 26 0 002 12a26 26 0 00.4 4.8 2.5 2.5 0 001.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 001.8-1.8A26 26 0 0022 12a26 26 0 00-.4-4.8zM10 15V9l5 3z' },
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
