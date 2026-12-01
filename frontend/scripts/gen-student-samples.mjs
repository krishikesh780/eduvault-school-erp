import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OUT = resolve(process.cwd(), 'public/samples/students');
mkdirSync(OUT, { recursive: true });

const students = [
  { id: 1, bg1: '#e0f2fe', bg2: '#bae6fd', skin: '#f2c9a0', hair: '#2b1c14', uniform: '#1e293b', tie: '#b91c1c', style: 'long' },
  { id: 2, bg1: '#fef3c7', bg2: '#fde68a', skin: '#d9a06a', hair: '#141414', uniform: '#1f2937', tie: '#1d4ed8', style: 'short' },
  { id: 3, bg1: '#dcfce7', bg2: '#bbf7d0', skin: '#f7d7b5', hair: '#4b2e1a', uniform: '#27364a', tie: '#047857', style: 'curly' },
  { id: 4, bg1: '#ede9fe', bg2: '#ddd6fe', skin: '#c98a55', hair: '#1b1210', uniform: '#1e2b3a', tie: '#7c3aed', style: 'short' },
  { id: 5, bg1: '#ffe4e6', bg2: '#fecdd3', skin: '#f4cba6', hair: '#3a2418', uniform: '#22303f', tie: '#be123c', style: 'long' },
  { id: 6, bg1: '#e0e7ff', bg2: '#c7d2fe', skin: '#e8b184', hair: '#101418', uniform: '#1d2635', tie: '#f59e0b', style: 'curly' },
];

function hairBack(s) {
  if (s.style === 'long') {
    return `<path d="M104 230 C104 120 152 88 200 88 C248 88 296 120 296 230 L296 372 C296 392 272 392 266 372 L266 250 L134 250 L134 372 C128 392 104 392 104 372 Z" fill="${s.hair}"/>`;
  }
  if (s.style === 'curly') {
    return `<circle cx="132" cy="176" r="34" fill="${s.hair}"/><circle cx="200" cy="146" r="44" fill="${s.hair}"/><circle cx="268" cy="176" r="34" fill="${s.hair}"/>`;
  }
  return '';
}

function hairFront(s) {
  if (s.style === 'long') {
    return `<path d="M122 214 C124 130 168 104 200 104 C234 104 278 130 280 214 C258 186 236 176 200 176 C164 176 144 186 122 214 Z" fill="${s.hair}"/>`;
  }
  if (s.style === 'curly') {
    return `<path d="M126 200 C130 138 164 118 200 118 C238 118 272 140 276 200 C254 178 232 168 200 168 C168 168 148 176 126 200 Z" fill="${s.hair}"/><circle cx="160" cy="150" r="20" fill="${s.hair}"/><circle cx="204" cy="132" r="24" fill="${s.hair}"/><circle cx="248" cy="152" r="20" fill="${s.hair}"/>`;
  }
  return `<path d="M124 206 C128 134 164 110 200 110 C238 110 274 136 276 206 C252 176 230 166 200 166 C170 166 148 176 124 206 Z" fill="${s.hair}"/>`;
}

students.forEach((s) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" width="400" height="500" role="img" aria-label="Sample student portrait">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${s.bg1}"/><stop offset="1" stop-color="${s.bg2}"/>
    </linearGradient>
  </defs>
  <rect width="400" height="500" fill="url(#g)"/>
  <circle cx="330" cy="86" r="72" fill="#ffffff" opacity="0.25"/>
  <circle cx="56" cy="420" r="86" fill="#ffffff" opacity="0.18"/>
  ${hairBack(s)}
  <path d="M84 500 C84 404 128 352 200 352 C272 352 316 404 316 500 Z" fill="${s.uniform}"/>
  <path d="M150 356 L200 424 L250 356 L234 346 L200 392 L166 346 Z" fill="#f8fafc"/>
  <path d="M200 424 L214 444 L200 496 L186 444 Z" fill="${s.tie}"/>
  <rect x="176" y="296" width="48" height="74" rx="20" fill="${s.skin}"/>
  <ellipse cx="200" cy="228" rx="78" ry="88" fill="${s.skin}"/>
  <circle cx="122" cy="236" r="14" fill="${s.skin}"/>
  <circle cx="278" cy="236" r="14" fill="${s.skin}"/>
  ${hairFront(s)}
  <ellipse cx="173" cy="228" rx="7" ry="9" fill="#1f2937"/>
  <ellipse cx="227" cy="228" rx="7" ry="9" fill="#1f2937"/>
  <circle cx="175" cy="225" r="2.4" fill="#ffffff"/>
  <circle cx="229" cy="225" r="2.4" fill="#ffffff"/>
  <path d="M158 206 Q173 198 188 206" stroke="${s.hair}" stroke-width="6" fill="none" stroke-linecap="round"/>
  <path d="M212 206 Q227 198 242 206" stroke="${s.hair}" stroke-width="6" fill="none" stroke-linecap="round"/>
  <path d="M200 232 L200 252 Q200 258 206 258" stroke="#c2835c" stroke-width="4" fill="none" stroke-linecap="round"/>
  <path d="M178 272 Q200 290 222 272" stroke="#a1552f" stroke-width="6" fill="none" stroke-linecap="round"/>
</svg>
`;
  writeFileSync(resolve(OUT, `student-${s.id}.svg`), svg, 'utf8');
});

console.log('generated', students.length, 'student samples');
