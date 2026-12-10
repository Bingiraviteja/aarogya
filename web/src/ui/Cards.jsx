// Card, FactsCard (Concern / Since / Fever / Also / BP or sugar), DoctorRow, DoctorPhoto, Avatar.
import React from 'react';
import { C, T } from './tokens.js';

export function Card({ children, tint = false, pad = 16, radius = 16, gap = 10, style, as: As = 'div', ...rest }) {
  return (
    <As
      style={{
        display: 'flex', flexDirection: 'column', gap, padding: pad, borderRadius: radius, boxSizing: 'border-box',
        border: tint ? 0 : `1px solid ${C.border}`, background: tint ? C.tint : C.white, ...style,
      }}
      {...rest}
    >
      {children}
    </As>
  );
}

export const FACT_ROWS = [
  ['concern', 'Concern'],
  ['since', 'Since'],
  ['fever', 'Fever'],
  ['also', 'Also'],
  ['bpSugar', 'BP or sugar'],
];

/** The label/value grid used on Waiting, MySummary, Doctor and Room. */
export function FactsGrid({ intake, labelWidth = 104, fontSize = 15 }) {
  const i = intake || {};
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `${labelWidth}px 1fr`, gap: '6px 12px', fontSize, lineHeight: 1.5 }}>
      {FACT_ROWS.map(([k, label]) => (
        <React.Fragment key={k}>
          <div style={{ color: C.muted }}>{label}</div>
          <div>{i[k] || '—'}</div>
        </React.Fragment>
      ))}
    </div>
  );
}

/**
 * <FactsCard intake={consult.intake} title="What the doctor will know" action={<IconButton …/>} />
 */
export function FactsCard({ intake, title = 'What the doctor will know', action, style, children }) {
  return (
    <Card style={style}>
      {title || action ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: action ? 48 : undefined }}>
          {title ? <h2 style={T.h2}>{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      <FactsGrid intake={intake} />
      {children}
    </Card>
  );
}

export function initials(name = '') {
  const clean = String(name).replace(/^dr\.?\s+/i, '').trim();
  return (clean[0] || '?').toUpperCase();
}

/** Letter circle (patients in the doctor's app: "R"). */
export function Avatar({ name, size = 48, bg = C.tint2, color = C.dark, fontSize, style }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, borderRadius: size / 2, background: bg, color, display: 'flex', alignItems: 'center',
      justifyContent: 'center', fontSize: fontSize || Math.round(size * 0.4), fontWeight: 600, flexShrink: 0, ...style }}>
      {initials(name)}
    </span>
  );
}

/** Doctor photo (round, object-position top) or initials when there is no photo. */
export function DoctorPhoto({ doctor, size = 48, bg = C.white, border, shadow, style }) {
  if (doctor?.photo) {
    return (
      <img
        src={doctor.photo}
        alt={`Photo of ${doctor.name}`}
        style={{ width: size, height: size, borderRadius: size / 2, objectFit: 'cover', objectPosition: 'center top', background: bg, flexShrink: 0,
          border, boxSizing: 'border-box', boxShadow: shadow, ...style }}
      />
    );
  }
  return <Avatar name={doctor?.name} size={size} style={{ border, boxShadow: shadow, boxSizing: 'border-box', ...style }} />;
}

/** Photo + name + specialty row (Waiting: "General Physician · will call you here"). */
export function DoctorRow({ doctor, sub, size = 48, tint = true, right, style, nameSize = 16 }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: tint ? '10px 14px' : 0, borderRadius: 12, background: tint ? C.tint : 'transparent', ...style }}>
      <DoctorPhoto doctor={doctor} size={size} />
      <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: nameSize, fontWeight: 600 }}>{doctor?.name}</div>
        <div style={{ fontSize: 14, color: C.muted }}>{sub ?? doctor?.specialty}</div>
      </div>
      {right}
    </div>
  );
}
