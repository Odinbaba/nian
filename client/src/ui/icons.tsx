import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, ...p });

export const I = {
  knot: (p: P) => (
    <svg {...base(p)}>
      <path d="M7.5 19.5c2.2-3 4.5-4.8 4.5-7.6 0-3.4-2.8-5.4-4.9-4.1-2.3 1.4-1.6 4.6 1.8 5.8 2.4.9 5 .9 7.4-.8" />
      <path d="M16.5 19.5c-2.2-3-4.5-4.8-4.5-7.6 0-3.4 2.8-5.4 4.9-4.1 2.3 1.4 1.6 4.6-1.8 5.8-2.4.9-5 .9-7.4-.8" />
    </svg>
  ),
  bell: (p: P) => (
    <svg {...base(p)}>
      <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </svg>
  ),
  moments: (p: P) => (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
      <path d="M3.5 12H2M22 12h-1.5" opacity=".5" />
    </svg>
  ),
  us: (p: P) => (
    <svg {...base(p)}>
      <circle cx="8.5" cy="9" r="3" />
      <circle cx="15.5" cy="9" r="3" />
      <path d="M3.5 19c.6-3 2.6-4.5 5-4.5 1.4 0 2.6.5 3.5 1.4.9-.9 2.1-1.4 3.5-1.4 2.4 0 4.4 1.5 5 4.5" />
    </svg>
  ),
  plus: (p: P) => (
    <svg {...base(p)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  close: (p: P) => (
    <svg {...base(p)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  ),
  check: (p: P) => (
    <svg {...base(p)}>
      <path d="m5 12.5 4.2 4L19 7" />
    </svg>
  ),
  checks: (p: P) => (
    <svg {...base(p)}>
      <path d="m2.5 12.5 4 4L15 8" />
      <path d="m11 16 1 .9L21 8" />
    </svg>
  ),
  chevron: (p: P) => (
    <svg {...base(p)}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  ),
  back: (p: P) => (
    <svg {...base(p)}>
      <path d="m15 6-6 6 6 6" />
    </svg>
  ),
  sparkle: (p: P) => (
    <svg {...base(p)}>
      <path d="M12 3.5c.6 3.9 2.2 5.6 6 6.3-3.8.7-5.4 2.4-6 6.2-.6-3.8-2.2-5.5-6-6.2 3.8-.7 5.4-2.4 6-6.3z" />
      <path d="M19 15.5c.25 1.6.9 2.3 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.2 2.25-.9 2.5-2.5z" />
    </svg>
  ),
  send: (p: P) => (
    <svg {...base(p)}>
      <path d="M4 12 20 4l-4.5 16-3.5-6.5z" />
      <path d="m12 13.5 8-9.5" />
    </svg>
  ),
  heart: (p: P) => (
    <svg {...base(p)}>
      <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z" />
    </svg>
  ),
  moon: (p: P) => (
    <svg {...base(p)}>
      <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" />
    </svg>
  ),
  sun: (p: P) => (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </svg>
  ),
  device: (p: P) => (
    <svg {...base(p)}>
      <rect x="2.5" y="4.5" width="13" height="10" rx="2" />
      <path d="M6 18.5h6" />
      <rect x="16.5" y="8.5" width="5" height="11" rx="1.5" />
    </svg>
  ),
  shield: (p: P) => (
    <svg {...base(p)}>
      <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" />
      <path d="m8.8 12 2.2 2.2 4.4-4.4" />
    </svg>
  ),
  key: (p: P) => (
    <svg {...base(p)}>
      <circle cx="8" cy="14" r="4.5" />
      <path d="m11.3 10.7 8.2-8.2M16.5 5.5l2.5 2.5M14 8l2 2" />
    </svg>
  ),
  qr: (p: P) => (
    <svg {...base(p)}>
      <rect x="3.5" y="3.5" width="6" height="6" rx="1.2" />
      <rect x="14.5" y="3.5" width="6" height="6" rx="1.2" />
      <rect x="3.5" y="14.5" width="6" height="6" rx="1.2" />
      <path d="M14.5 14.5h2.5v2.5M20.5 14.5v.01M14.5 20.5h.01M17.5 20.5h3v-3" />
    </svg>
  ),
  scan: (p: P) => (
    <svg {...base(p)}>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M4 12h16" />
    </svg>
  ),
  copy: (p: P) => (
    <svg {...base(p)}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </svg>
  ),
  trash: (p: P) => (
    <svg {...base(p)}>
      <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5" />
    </svg>
  ),
  edit: (p: P) => (
    <svg {...base(p)}>
      <path d="M4.5 19.5 5.5 15 15.8 4.7a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L9 18.5z" />
    </svg>
  ),
  pause: (p: P) => (
    <svg {...base(p)}>
      <path d="M8.5 5v14M15.5 5v14" />
    </svg>
  ),
  play: (p: P) => (
    <svg {...base(p)}>
      <path d="M7 4.5v15l12.5-7.5z" />
    </svg>
  ),
  calendar: (p: P) => (
    <svg {...base(p)}>
      <rect x="3.5" y="5" width="17" height="15" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  ),
  letter: (p: P) => (
    <svg {...base(p)}>
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
      <path d="m3.5 7 8.5 6 8.5-6" />
    </svg>
  ),
  star: (p: P) => (
    <svg {...base(p)}>
      <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" />
    </svg>
  ),
  gear: (p: P) => (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
    </svg>
  ),
  lock: (p: P) => (
    <svg {...base(p)}>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </svg>
  ),
  bolt: (p: P) => (
    <svg {...base(p)}>
      <path d="M13 2.5 4.5 13.5H12L11 21.5l8.5-11H12z" />
    </svg>
  ),
  download: (p: P) => (
    <svg {...base(p)}>
      <path d="M12 3.5v12M7 11l5 5 5-5M4.5 20.5h15" />
    </svg>
  ),
  share: (p: P) => (
    <svg {...base(p)}>
      <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12.5v6A2 2 0 0 0 7 20.5h10a2 2 0 0 0 2-2v-6" />
    </svg>
  ),
  link: (p: P) => (
    <svg {...base(p)}>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  ),
  wish: (p: P) => (
    <svg {...base(p)}>
      <path d="M12 21c4.5-3.5 7-6.8 7-10.2A4.8 4.8 0 0 0 14.2 6c-.8 0-1.6.2-2.2.6A4.4 4.4 0 0 0 9.8 6 4.8 4.8 0 0 0 5 10.8C5 14.2 7.5 17.5 12 21z" />
      <path d="M12 6.6V3.5M10 4.5h4" />
    </svg>
  ),
  fire: (p: P) => (
    <svg {...base(p)}>
      <path d="M12 21c-3.6 0-6.5-2.6-6.5-6.1 0-3.4 2.6-5.3 3.6-8.4.4 2 1.6 3 2.6 3.5.2-2.6 1.3-4.9 3.4-6.5 0 3.3 3.4 5.3 3.4 10.4 0 4-2.9 7.1-6.5 7.1z" />
    </svg>
  ),
  globe: (p: P) => (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5S9.6 5.9 12 3.5z" />
    </svg>
  ),
  eye: (p: P) => (
    <svg {...base(p)}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  wave: (p: P) => (
    <svg {...base(p)}>
      <path d="M2.5 12c2 0 2-4 4-4s2 8 4 8 2-10 4-10 2 12 4 12 2-6 3-6" />
    </svg>
  ),
  keyboard: (p: P) => (
    <svg {...base(p)}>
      <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
      <path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7.5 14h9" />
    </svg>
  ),
};
