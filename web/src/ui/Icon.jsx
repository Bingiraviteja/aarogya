// Inline stroke icons copied from the wireframes' SVG paths (24×24, stroke 1.8, round caps).
import React from 'react';
import { C } from './tokens.js';

const PHONE = <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />;
const PIN = <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" />;

export const ICONS = {
  back: <path d="M15 6l-6 6 6 6" />,
  chevron: <path d="M9 6l6 6-6 6" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  mute: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16" /></>,
  phone: PHONE,
  end: PHONE, // rendered rotated 135°
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  image: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 16l5-5 4 4 3-3 6 6" /></>,
  file: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 16h5" /></>,
  fileAdd: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M12 11v6M9 14h6" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12l5 5 9-10" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  location: <>{PIN}<circle cx="12" cy="9.5" r="2.5" /></>,
  locationPlus: <>{PIN}<path d="M12 7v5M9.5 9.5h5" /></>,
  hospital: <><path d="M3 10h18v11H3z" /><path d="M8 10V4h8v6" /><path d="M12 5.5v3M10.5 7h3" /><path d="M6.5 13.5h2M6.5 17h2M15.5 13.5h2M15.5 17h2M10.5 21v-3.5h3V21" /></>,
  building: <path d="M5 21V5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v16M3 21h18M12 8v4M10 10h4M10 21v-4h4v4" />,
  cart: <><path d="M4 5h2l2 10h9l2-7H7" /><circle cx="9" cy="19" r="1.5" /><circle cx="17" cy="19" r="1.5" /></>,
  bell: <><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  play: <path d="M8 5l11 7-11 7z" />,
  pause: <><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></>,
  speaker: <><path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /></>,
  video: <><rect x="3" y="6" width="12" height="12" rx="2" /><path d="M15 10l6-3v10l-6-3z" /></>,
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  home: <path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z" />,
  rupee: <path d="M7 4h10M7 8.5h10M10 4c3.3 0 5 1.6 5 4.5S13.3 13 10 13H8l7 7" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  send: <path d="M4 12l16-8-6 16-3-6z" />,
  keyboard: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  scan: <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16z" />,
  pulse: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  drop: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />,
  pill: <><rect x="3" y="9" width="18" height="6" rx="3" /><path d="M12 9v6" /></>,
  chat: <path d="M4 5h16v11H9l-5 4z" />,
  card: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h4" /></>,
  share: <><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.3 13.2l7.4 4.4M15.7 6.4l-7.4 4.4" /></>,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  map: <><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z" /><path d="M9 4v14M15 6v14" /></>,
  warning: <><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17h.01" /></>,
};

const FILLED = new Set(['play', 'pause', 'star']);

/**
 * <Icon name="back" />  size 22, colour dark green, stroke 1.8 — like every wireframe icon.
 * Filled icons (play, pause, star) use `color` as fill. Pass `title` to make it a labelled image.
 */
export function Icon({ name, size = 22, color = C.dark, strokeWidth = 1.8, fill, title, style, ...rest }) {
  const body = ICONS[name];
  if (!body) return null;
  const filled = FILLED.has(name);
  const rot = name === 'end' ? { transform: 'rotate(135deg)' } : null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? fill || color : fill || 'none'}
      stroke={filled ? (fill && fill !== color ? color : 'none') : color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      style={{ flexShrink: 0, ...rot, ...style }}
      {...rest}
    >
      {body}
    </svg>
  );
}

/** Green filled circle with a white tick (the wireframes' "Done" mark). */
export function DoneMark({ size = 28, label = 'Done', style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={label} style={{ flexShrink: 0, ...style }}>
      <circle cx="12" cy="12" r="10" fill={C.green} />
      <path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default Icon;
