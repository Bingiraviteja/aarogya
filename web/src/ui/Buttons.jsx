// Buttons from the wireframes. Each renders a <Link> (to), <a> (href, e.g. tel:), or <button> (onClick).
import React from 'react';
import { Link } from 'react-router-dom';
import { C } from './tokens.js';
import { Icon } from './Icon.jsx';

function Base({ to, href, onClick, disabled, loading, children, style, testid, label, type = 'button', target, download, pressed, ...rest }) {
  const s = { cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1, ...style };
  const common = { 'data-testid': testid, 'aria-label': label, style: s, ...rest };
  const body = loading ? <Dots color={s.color || C.white} /> : children;
  if (to && !disabled) return <Link to={to} {...common} onClick={onClick}>{body}</Link>;
  if (href && !disabled) return <a href={href} target={target} download={download} rel={target ? 'noreferrer' : undefined} {...common} onClick={onClick}>{body}</a>;
  return (
    <button type={type} onClick={onClick} disabled={disabled || loading} aria-pressed={pressed} aria-busy={loading || undefined} {...common}>
      {body}
    </button>
  );
}

function Dots({ color }) {
  return (
    <span aria-label="Working" role="status" style={{ display: 'inline-flex', gap: 5 }}>
      {[0, 0.2, 0.4].map((d) => <span key={d} className="ag-dot" style={{ animationDelay: `${d}s`, background: color }} />)}
    </span>
  );
}

const btn = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', fontFamily: 'inherit',
  fontWeight: 600, textDecoration: 'none', flexShrink: 0, borderRadius: 12,
};

/** Green 56 px primary action ("I agree, ask the doctor to call"). size="md" → 52 px / 16 px text. */
export function PrimaryButton({ icon, children, size = 'lg', style, ...p }) {
  const md = size === 'md';
  return (
    <Base {...p} style={{ ...btn, height: md ? 52 : 56, gap: 10, background: C.primary, color: C.white, border: 0, fontSize: md ? 16 : 18, ...style }}>
      {icon ? <Icon name={icon} size={20} color={C.white} /> : null}
      {children}
    </Base>
  );
}

const TONES = {
  green: { color: C.dark, borderColor: C.border },
  muted: { color: C.muted, borderColor: C.border },
  danger: { color: C.dangerText, borderColor: C.dangerText },
};

/** White 52 px button with a light border ("Add a report", "Cancel request"). tone: green | muted | danger. */
export function SecondaryButton({ icon, children, tone = 'green', style, ...p }) {
  const t = TONES[tone] || TONES.green;
  return (
    <Base {...p} style={{ ...btn, height: 52, gap: 8, border: `1px solid ${t.borderColor}`, background: C.white, color: t.color, fontSize: 16, ...style }}>
      {icon ? <Icon name={icon} size={20} color={t.color} /> : null}
      {children}
    </Base>
  );
}

/** White 52 px button with a green outline ("Set reminder"). */
export function OutlineButton({ icon, children, style, ...p }) {
  return (
    <Base {...p} style={{ ...btn, height: 52, gap: 8, border: `1px solid ${C.green}`, background: C.white, color: C.dark, fontSize: 16, ...style }}>
      {icon ? <Icon name={icon} size={20} color={C.dark} /> : null}
      {children}
    </Base>
  );
}

/** Tinted pill (#E3F4E8) used for "Reminders set" / done states. */
export function TintButton({ icon, children, style, ...p }) {
  return (
    <Base {...p} style={{ ...btn, height: 52, gap: 8, border: 0, background: C.tint2, color: C.dark, fontSize: 16, ...style }}>
      {icon ? <Icon name={icon} size={20} color={C.dark} /> : null}
      {children}
    </Base>
  );
}

/** Underlined text action, 48 px tall ("Type instead", "Type my address instead"). */
export function TextButton({ children, color = C.dark, size = 16, style, ...p }) {
  return (
    <Base {...p} style={{ height: 48, padding: '0 16px', border: 0, background: 'transparent', fontFamily: 'inherit', fontSize: size, fontWeight: 600,
      color, textDecoration: 'underline', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', ...style }}>
      {children}
    </Base>
  );
}

/** Round icon-only button (48 px default). variant: outline | solid | tint | danger. Always pass `label`. */
export function IconButton({ icon, label, size = 48, iconSize, variant = 'outline', color, style, ...p }) {
  const v = {
    outline: { background: C.white, border: `1px solid ${C.border}`, ink: C.dark },
    solid: { background: C.green, border: 0, ink: C.white },
    tint: { background: C.tint, border: `1px solid ${C.green}`, ink: C.green },
    danger: { background: C.danger, border: 0, ink: C.white },
  }[variant];
  return (
    <Base {...p} label={label} style={{ width: size, height: size, borderRadius: size / 2, border: v.border, background: v.background, display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: 0, boxSizing: 'border-box', flexShrink: 0, textDecoration: 'none', ...style }}>
      <Icon name={icon} size={iconSize || Math.round(size * 0.46)} color={color || v.ink} />
    </Base>
  );
}

export { Dots };
