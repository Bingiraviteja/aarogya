// The Aarogya nurse mark: green rounded square, white speech bubble, green pulse line.
import React from 'react';
import { C } from './tokens.js';

export function Logo({ size = 40, label = 'Aarogya logo', style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={label} style={{ flexShrink: 0, ...style }}>
      <rect width="40" height="40" rx="10" fill={C.green} />
      <path d="M20 9c-7.2 0-13 4.5-13 10 0 3.1 1.8 5.8 4.7 7.7L10.5 32l5.6-3.3c1.2.3 2.5.4 3.9.4 7.2 0 13-4.5 13-10S27.2 9 20 9z" fill="#FFFFFF" />
      <path d="M12.5 19.5h3.5l2-4 3 8 2-4h4.5" fill="none" stroke={C.green} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Logo + "Aarogya" wordmark (Main / Login headers). */
export function Brand({ size = 40, fontSize = 20, style }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, ...style }}>
      <Logo size={size} />
      <div style={{ fontSize, fontWeight: 600, color: C.dark }}>Aarogya</div>
    </div>
  );
}

export default Logo;
