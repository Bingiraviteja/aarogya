// Aarogya pictures: every hand-drawn SVG in direction A's style (warm tinted blob or tile, ink #2B2320 line
// drawing, marigold / coral / teal accents). One import, addressed by name:
//
//   import { FactPicture, DeptPicture, StoryPicture, NextPicture, JourneyPicture, Glyph, ... } from '../ui/pictures.jsx';
//   <FactPicture kind="since" size={34} />        // the 14 fact kinds of SPEC 10 (unknown kind -> "problem")
//   <DeptPicture department="Neurology" size={50} /> // the 11 departments of SPEC 5 (aliases accepted)
//   <StoryPicture n={1} />  <NextPicture kind="wait" />  <JourneyPicture step={2} />  <Glyph name="mic" />
//
// All pictures are decorative (aria-hidden) unless `title` is passed.
import { useId } from 'react';
import { kolamPath, ring } from './kolamGeometry.js';

const INK = '#2B2320';
const svgProps = (size, title, extra = {}) => ({
  width: size,
  height: size,
  role: title ? 'img' : undefined,
  'aria-hidden': title ? undefined : true,
  focusable: 'false',
  ...extra,
});
const Title = ({ t }) => (t ? <title>{t}</title> : null);

// =====================================================================================
// Fact kinds (32x32): tinted blob + ink line drawing
// =====================================================================================
const BLOB = 'M16.5 2.6c6.8.2 12.4 4.6 12.7 11.6.3 7.6-5.1 14.6-13 14.9C8.4 29.4 2.8 23.6 2.7 16.3 2.6 8.6 8.9 2.4 16.5 2.6z';
const TINTS = { coral: '#FAD3C4', teal: '#CDEBE5', mari: '#FCE2AE', sky: '#D6E7F2', leaf: '#D2EFDD' };

const line = { fill: 'none', stroke: INK, strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' };

const FACT_ART = {
  problem: {
    tint: 'coral',
    art: (
      <>
        <g {...line} transform="rotate(-38 16 16)">
          <rect x="5.5" y="11.6" width="21" height="8.8" rx="4.4" fill="#fff" />
          <rect x="12.2" y="11.6" width="7.6" height="8.8" fill="#F6B19C" stroke="none" />
          <path d="M12.2 11.6v8.8M19.8 11.6v8.8" />
        </g>
        <g fill={INK} transform="rotate(-38 16 16)">
          <circle cx="14.6" cy="14.6" r=".9" /><circle cx="17.4" cy="17.4" r=".9" /><circle cx="17.4" cy="14.6" r=".9" /><circle cx="14.6" cy="17.4" r=".9" />
        </g>
      </>
    ),
  },
  where: {
    tint: 'teal',
    art: (
      <>
        <g {...line}>
          <circle cx="16" cy="8.4" r="3.4" fill="#fff" />
          <path d="M9.5 27.5v-7.3c0-4 2.9-7 6.5-7s6.5 3 6.5 7v7.3" fill="#fff" />
        </g>
        <circle cx="16" cy="19.4" r="3.1" fill="#E2765A" />
        <circle cx="16" cy="19.4" r="5.3" fill="none" stroke="#E2765A" strokeWidth="1.3" opacity=".5" />
      </>
    ),
  },
  since: {
    tint: 'mari',
    art: (
      <>
        <g {...line}>
          <rect x="6.5" y="8.5" width="19" height="17" rx="3.5" fill="#fff" />
          <path d="M6.5 13.5h19" />
          <path d="M11.5 6v4.5M20.5 6v4.5" />
        </g>
        <path d="M6.5 13.5V12a3.5 3.5 0 0 1 3.5-3.5h12a3.5 3.5 0 0 1 3.5 3.5v1.5z" fill="#F2A93B" />
        <g fill={INK}><circle cx="11.5" cy="18" r="1.1" /><circle cx="16" cy="18" r="1.1" /><circle cx="20.5" cy="18" r="1.1" /><circle cx="11.5" cy="21.8" r="1.1" /><circle cx="16" cy="21.8" r="1.1" /></g>
      </>
    ),
  },
  severity: {
    tint: 'coral',
    art: (
      <>
        <path d="M5.5 21.5a10.5 10.5 0 0 1 4.2-8.4" fill="none" stroke="#2A9D8F" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M11.5 12a10.5 10.5 0 0 1 9 0" fill="none" stroke="#F2A93B" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M22.3 13.1a10.5 10.5 0 0 1 4.2 8.4" fill="none" stroke="#E2765A" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M16 21.5l5-6" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        <circle cx="16" cy="21.5" r="2.2" fill={INK} />
      </>
    ),
  },
  worse: {
    tint: 'coral',
    art: <g {...line} strokeWidth="2.1"><path d="M6 23l6-6 4.5 3.5L25 10" /><path d="M19 10h6v6" /></g>,
  },
  better: {
    tint: 'teal',
    art: <g {...line} strokeWidth="2.1"><path d="M6 10l6 6 4.5-3.5L25 22" /><path d="M19 22h6v-6" /></g>,
  },
  other_symptoms: {
    tint: 'mari',
    art: (
      <>
        <g {...line}>
          <path d="M13.5 19V8.5a2.5 2.5 0 0 1 5 0V19a4.6 4.6 0 1 1-5 0z" fill="#fff" />
          <path d="M21.5 10h2.5M21.5 13.5h2.5" />
        </g>
        <circle cx="16" cy="22.7" r="2.6" fill="#E2765A" />
        <path d="M16 21V13" stroke="#E2765A" strokeWidth="2.2" strokeLinecap="round" />
      </>
    ),
  },
  tried: {
    tint: 'teal',
    art: (
      <g transform="rotate(-40 16 16)">
        <rect x="6" y="11.5" width="20" height="9" rx="4.5" fill="#fff" stroke={INK} strokeWidth="1.9" />
        <path d="M16 11.5h5.5a4.5 4.5 0 0 1 0 9H16z" fill="#2A9D8F" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
        <path d="M9.6 14.2h3" stroke="#D3EEE9" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    ),
  },
  history: {
    tint: 'sky',
    art: (
      <g {...line}>
        <path d="M8.2 12.5A9 9 0 1 1 7 16.5" fill="#fff" />
        <path d="M5.5 9.5l2.7 3 3.3-1.8" />
        <path d="M16 11v5.5l3.5 2" />
      </g>
    ),
  },
  allergy: {
    tint: 'coral',
    art: (
      <>
        <g fill="#fff" stroke={INK} strokeWidth="1.6">
          <circle cx="16" cy="9.5" r="3.6" /><circle cx="22.2" cy="14" r="3.6" /><circle cx="19.8" cy="21.3" r="3.6" /><circle cx="12.2" cy="21.3" r="3.6" /><circle cx="9.8" cy="14" r="3.6" />
        </g>
        <circle cx="16" cy="16" r="3.3" fill="#F2A93B" stroke={INK} strokeWidth="1.6" />
      </>
    ),
  },
  reports: {
    tint: 'sky',
    art: (
      <g {...line}>
        <path d="M9 5.5h9.5l5 5v16H9z" fill="#fff" />
        <path d="M18.5 5.5v5h5" />
        <path d="M12.5 15.5h7M12.5 19h7M12.5 22.5h4" />
      </g>
    ),
  },
  second_opinion: {
    tint: 'mari',
    art: (
      <g {...line} strokeWidth="1.8">
        <path d="M5.5 8.5h12v8h-7l-3.5 3v-3H5.5z" fill="#fff" />
        <path d="M14.5 13.5h12v8h-1.5v3l-3.5-3h-7z" fill="#F2A93B" />
      </g>
    ),
  },
  name: {
    tint: 'teal',
    art: (
      <g {...line}>
        <rect x="5" y="8" width="22" height="16" rx="3.5" fill="#fff" />
        <circle cx="12" cy="14.5" r="2.6" fill="#F6B19C" />
        <path d="M8.3 20.5c.6-2 2-3 3.7-3s3.1 1 3.7 3" />
        <path d="M18.5 13.5h5M18.5 17.5h4" />
      </g>
    ),
  },
  phone: {
    tint: 'teal',
    art: (
      <>
        <g {...line}>
          <rect x="10" y="5" width="12" height="22" rx="3" fill="#fff" />
          <path d="M14 23.5h4" />
        </g>
        <rect x="12" y="8" width="8" height="12" rx="1" fill="#7CCFC2" />
      </>
    ),
  },
};
const KIND_ALIAS = { other: 'other_symptoms', symptoms: 'other_symptoms', second: 'second_opinion', duration: 'since', onset: 'since', location: 'where', medicine: 'tried', medicines: 'tried', past: 'history' };
export const FACT_KINDS = Object.keys(FACT_ART);
export const factKind = (kind) => {
  const k = String(kind || '').toLowerCase();
  return FACT_ART[k] ? k : KIND_ALIAS[k] || 'problem';
};

export function FactPicture({ kind, size = 34, title, className }) {
  const f = FACT_ART[factKind(kind)];
  return (
    <svg viewBox="0 0 32 32" className={className} {...svgProps(size, title)} style={{ flex: 'none' }}>
      <Title t={title} />
      <path d={BLOB} fill={TINTS[f.tint]} />
      {f.art}
    </svg>
  );
}

// =====================================================================================
// Departments (64x64): a soft object with an ink outline, a white highlight, marigold sparkle
// =====================================================================================
const dl = { stroke: INK, strokeWidth: 2.4, strokeLinejoin: 'round', strokeLinecap: 'round' };
const Sparkle = ({ x, y, s = 1 }) => (
  <path transform={`translate(${x} ${y}) scale(${s})`} d="M0-5.2l1.6 3.6 3.6 1.6-3.6 1.6L0 5.2l-1.6-3.6L-5.2 0l3.6-1.6z" fill="#F2A93B" />
);

const DEPT_ART = {
  'General Medicine': (
    <>
      <circle cx="18" cy="50" r="10" fill="#FCE2AE" opacity=".8" />
      <path d="M18 8v14a12 12 0 0 0 24 0V8" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />
      <path d="M30 34v8a12 12 0 0 0 24 0v-6" fill="none" stroke="#0F6E68" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="54" cy="31" r="6.5" fill="#7CCFC2" stroke={INK} strokeWidth="2.4" />
      <circle cx="54" cy="31" r="2.4" fill="#fff" />
      <g fill="#F2A93B" stroke={INK} strokeWidth="2"><rect x="14" y="5" width="8" height="5" rx="2.5" /><rect x="38" y="5" width="8" height="5" rx="2.5" /></g>
    </>
  ),
  Gastroenterology: (
    <>
      <path d="M28 6v11c0 4-3.4 6.4-7.4 8.5C14.4 28.8 10 35 10 43c0 9.4 7.4 15.5 18 15.5 13.6 0 26-9.4 26-22 0-8.6-6.4-13.6-12.8-12.6-5.4.8-7.2-1.4-7.2-6.4V6" fill="#F6A98F" {...dl} />
      <path d="M18 44c2 5 7 7 12 6" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".8" />
      <path d="M40 33c3 0 6 2 6.5 5" fill="none" stroke="#A6402A" strokeWidth="2" strokeLinecap="round" opacity=".6" />
      <g fill="#F2A93B"><circle cx="50" cy="12" r="2.2" /><circle cx="55" cy="19" r="1.4" /></g>
    </>
  ),
  Dermatology: (
    <>
      <path d="M32 6C24 18 15 27 15 38a17 17 0 0 0 34 0C49 27 40 18 32 6z" fill="#FFD9A8" {...dl} />
      <path d="M23 40a9 9 0 0 0 7 8" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <g fill="#E2765A" opacity=".55"><circle cx="36" cy="34" r="2" /><circle cx="40" cy="41" r="1.5" /><circle cx="33" cy="44" r="1.3" /></g>
      <Sparkle x={50} y={15.2} /><Sparkle x={12} y={17} s={0.6} />
    </>
  ),
  Gynaecology: (
    <>
      <circle cx="50" cy="50" r="9" fill="#FCE2AE" opacity=".8" />
      <circle cx="32" cy="24" r="16" fill="#F6B19C" {...dl} />
      <circle cx="32" cy="24" r="8.5" fill="#FFF6E6" {...dl} />
      <path d="M28.4 40h7.2v5.4h6v7h-6v6h-7.2v-6h-6v-7h6z" fill="#F6B19C" {...dl} />
      <path d="M21 17a12 12 0 0 1 7-6" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".85" />
      <g fill="#E2765A">
        <path d="M32 19.5c1.6 1.6 1.6 3.2 0 4.8-1.6-1.6-1.6-3.2 0-4.8z" />
        <path d="M27.6 24.4c2.2-.6 3.6.2 4.4 1.6-2.2.6-3.6-.2-4.4-1.6zM36.4 24.4c-2.2-.6-3.6.2-4.4 1.6 2.2.6 3.6-.2 4.4-1.6z" />
      </g>
      <Sparkle x={53} y={11} s={0.8} />
    </>
  ),
  Orthopaedics: (
    <>
      <circle cx="50" cy="50" r="9" fill="#7CCFC2" opacity=".6" />
      <g transform="rotate(-45 32 32)" fill="#FFF6E6" {...dl}>
        <path d="M14 26a6 6 0 1 1 6-8h24a6 6 0 1 1 6 8 6 6 0 1 1-6 8H20a6 6 0 1 1-6-8z" transform="translate(0 6)" />
      </g>
      <path d="M24 38l12-12" stroke="#F2A93B" strokeWidth="2.4" strokeLinecap="round" opacity=".8" />
    </>
  ),
  Cardiology: (
    <>
      <path d="M32 55C16 44 7 35 7 23.5 7 15.5 13 10 20.5 10c5 0 9 2.8 11.5 6.8C34.5 12.8 38.5 10 43.5 10 51 10 57 15.5 57 23.5 57 35 48 44 32 55z" fill="#F08A7A" {...dl} />
      <path d="M13 30h10l3.5-7 5 14 4-9 2.5 2H51" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  ENT: (
    <>
      <path d="M20 26a14 14 0 0 1 28 0c0 8-6 10-8.5 14S37 54 30 54c-4.5 0-7.5-2.5-8.5-6" fill="#F6B19C" {...dl} />
      <path d="M28 27a6 6 0 0 1 12 0c0 4-4 5-4 8" fill="none" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M52 20c3 3 3 9 0 12M56 16c5 5 5 15 0 20" fill="none" stroke="#2A9D8F" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  Paediatrics: (
    <>
      <circle cx="14" cy="52" r="9" fill="#CDEBE5" />
      <circle cx="32" cy="36" r="19" fill="#F9CFA8" {...dl} />
      <path d="M30.5 17.6c-1.4-5 2.4-9.4 6.8-7.6 3.4 1.4 2.6 6.4-1.2 6" fill="none" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
      <g fill="none" stroke={INK} strokeWidth="2.3" strokeLinecap="round"><path d="M22.5 34.5q3.2-3.2 6.4 0" /><path d="M35.1 34.5q3.2-3.2 6.4 0" /><path d="M28 42.6q4 3.6 8 0" /></g>
      <g fill="#E2765A" opacity=".6"><circle cx="21.5" cy="40.5" r="3" /><circle cx="42.5" cy="40.5" r="3" /></g>
      <path d="M18.5 28a14 14 0 0 1 6-7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".8" />
      <Sparkle x={53} y={14} s={0.85} />
    </>
  ),
  Psychiatry: (
    <>
      <circle cx="50" cy="52" r="9" fill="#FCE2AE" opacity=".8" />
      <path d="M24 58V48C14.5 44 10 36.5 10 28 10 15 20 6 33 6s21 9 21 20c0 2-.4 3.7-1 5.3l5 7.3c.7 1 0 2.4-1.2 2.4H53v6c0 3-2.2 5-5 5h-6v6" fill="#CDEBE5" {...dl} />
      <path d="M32 34c-6-3.6-10-7.2-10-11.2 0-3 2.3-5.2 5-5.2 2 0 4 1.2 5 3 1-1.8 3-3 5-3 2.7 0 5 2.2 5 5.2 0 4-4 7.6-10 11.2z" fill="#E2765A" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M15 24a17 17 0 0 1 8-12" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".85" />
      <Sparkle x={47} y={14} s={0.65} />
    </>
  ),
  Neurology: (
    <>
      <circle cx="14" cy="52" r="8" fill="#FCE2AE" opacity=".85" />
      <path d="M14 34c-5-3-6-10-2-14 0-7 6-12 13-11 3-3 9-4 13-1 5-2 12 1 13 7 5 2 7 8 4 13 2 5-1 11-6 12-2 4-7 6-11 4l-2 6c-.5 2-3 2-3.5 0l-1-6c-4.5 2-10.5 1-12.5-3-4 0-7-3-5-7z" fill="#F6C3B5" {...dl} />
      <g fill="none" stroke="#B9583F" strokeWidth="2.1" strokeLinecap="round" opacity=".85">
        <path d="M22 18c3 0 5 2 5 5" /><path d="M33 12.5c-1 3 0 6 3 7" /><path d="M44 18c-3 1-4 4-3 7" /><path d="M20 30c3-2 7-2 9 1" /><path d="M36 30c2 3 6 4 9 2" />
      </g>
      <path d="M16 25c0-4 3-8 7-9" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".85" />
      <Sparkle x={55} y={9} s={0.8} />
    </>
  ),
  Pulmonology: (
    <>
      <path d="M27 20C17 18 9 30 9 44c0 8 5 12 11 11 5-1 8-5 8-11V22c0-1-.4-1.8-1-2zM37 20c10-2 18 10 18 24 0 8-5 12-11 11-5-1-8-5-8-11V22c0-1 .4-1.8 1-2z" fill="#A9DCD2" {...dl} />
      <path d="M32 5v21M32 24c-2.6 3-5.6 4-9 4M32 24c2.6 3 5.6 4 9 4" fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
      <g fill="none" stroke="#0F6E68" strokeWidth="2" strokeLinecap="round" opacity=".7"><path d="M24 32c-3 2-5 5-6 9" /><path d="M40 32c3 2 5 5 6 9" /></g>
      <path d="M13.5 41c0-6 2-11 6-14" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".85" />
      <g stroke={INK} strokeWidth="1.6" strokeLinecap="round"><path d="M30 10h4M30 15h4" /></g>
      <Sparkle x={53} y={12} s={0.75} />
    </>
  ),
};
export const DEPARTMENTS = Object.keys(DEPT_ART);
const DEPT_ALIAS = {
  general: 'General Medicine', 'general medicine': 'General Medicine', medicine: 'General Medicine',
  gastro: 'Gastroenterology', gastroenterology: 'Gastroenterology',
  derm: 'Dermatology', dermatology: 'Dermatology', skin: 'Dermatology',
  gyn: 'Gynaecology', gynaecology: 'Gynaecology', gynecology: 'Gynaecology', obgyn: 'Gynaecology', 'obstetrics and gynaecology': 'Gynaecology',
  ortho: 'Orthopaedics', orthopaedics: 'Orthopaedics', orthopedics: 'Orthopaedics',
  cardio: 'Cardiology', cardiology: 'Cardiology',
  ent: 'ENT', 'ear, nose and throat': 'ENT',
  paeds: 'Paediatrics', paediatrics: 'Paediatrics', pediatrics: 'Paediatrics',
  psych: 'Psychiatry', psychiatry: 'Psychiatry',
  neuro: 'Neurology', neurology: 'Neurology',
  pulmo: 'Pulmonology', pulmonology: 'Pulmonology', pulmonary: 'Pulmonology', 'respiratory medicine': 'Pulmonology',
};
export const deptName = (department) => {
  if (DEPT_ART[department]) return department;
  return DEPT_ALIAS[String(department || '').trim().toLowerCase()] || 'General Medicine';
};
export function DeptPicture({ department, size = 50, title, className }) {
  return (
    <svg viewBox="0 0 64 64" className={className} {...svgProps(size, title)} style={{ flex: 'none' }}>
      <Title t={title} />
      {DEPT_ART[deptName(department)]}
    </svg>
  );
}

// =====================================================================================
// Journey strip (32x32, white on the step disc)
// =====================================================================================
const JOURNEY_ART = {
  1: (
    <>
      <path d="M5 7.5h18a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-8l-6 5v-5H8a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3z" fill="#fff" />
      <g stroke="#0F6E68" strokeWidth="2.2" strokeLinecap="round"><path d="M11 12.5v4M14.5 11v7M18 12.5v4M21.5 13.5v2" /></g>
    </>
  ),
  2: (
    <>
      <rect x="7" y="5.5" width="18" height="22" rx="3" fill="#fff" />
      <rect x="12" y="3.5" width="8" height="4.5" rx="1.5" fill="#F2A93B" />
      <path d="M11 14l2 2 3.5-3.5M11 21l2 2 3.5-3.5" fill="none" stroke="#0F6E68" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19 15h3M19 22h3" stroke="#C9B6A3" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  3: (
    <>
      <circle cx="16" cy="11" r="5.5" fill="#fff" />
      <path d="M6.5 28c0-6 4.2-9.5 9.5-9.5s9.5 3.5 9.5 9.5z" fill="#fff" />
      <path d="M12.5 19.3v3.2a3 3 0 0 0 6 0" fill="none" stroke="#0F6E68" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="18.5" cy="24" r="1.6" fill="#E2765A" />
      <path d="M14.5 18.8l1.5 3 1.5-3" fill="#7CCFC2" />
    </>
  ),
};
export function JourneyPicture({ step, size = 30, className }) {
  return (
    <svg viewBox="0 0 32 32" className={className} {...svgProps(size)}>
      {JOURNEY_ART[step] || JOURNEY_ART[1]}
    </svg>
  );
}

// =====================================================================================
// The three-step story on the start screen (94x74, sits on a tinted rounded tile)
// =====================================================================================
export const STORY_BG = { 1: '#D3EEE9', 2: '#FCE7BF', 3: '#FBDCD0' };
export function StoryPicture({ n, className }) {
  const art = {
    1: (
      <>
        <circle cx="76" cy="66" r="26" fill="#BDE4DC" />
        <path d="M18 80c0-15 8-24 20-24s20 9 20 24z" fill="#E2765A" />
        <rect x="34" y="47" width="8" height="10" fill="#A86E47" />
        <circle cx="38" cy="38" r="12" fill="#B37650" />
        <path d="M26 39c0-9 5-14 12-14s12 5 12 14c-2-5-6-8-12-8s-10 3-12 8z" fill={INK} />
        <path d="M33 44c3 2 7 2 10 0" stroke="#5C2E18" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M54 14h28a6 6 0 0 1 6 6v12a6 6 0 0 1-6 6H66l-8 6v-6h-4a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z" fill="#fff" />
        <g stroke="#0F6E68" strokeWidth="2.6" strokeLinecap="round"><path d="M60 23v6M65 20v12M70 22v8M75 24v4M80 22v8" /></g>
      </>
    ),
    2: (
      <>
        <circle cx="16" cy="70" r="24" fill="#FAD69A" />
        <path d="M24 80c0-15 8-24 20-24s20 9 20 24z" fill="#fff" />
        <path d="M39 56l5 8 5-8z" fill="#2A9D8F" />
        <rect x="40" y="47" width="8" height="10" fill="#B07850" />
        <circle cx="44" cy="38" r="12" fill="#B97D54" />
        <path d="M32 37c0-8 5-13 12-13s12 5 12 13c-3-4-6-6-12-6s-9 2-12 6z" fill={INK} />
        <path d="M31 40a13 13 0 0 1 26 0" fill="none" stroke={INK} strokeWidth="3" />
        <rect x="28" y="37" width="6" height="10" rx="3" fill="#E2765A" />
        <rect x="54" y="37" width="6" height="10" rx="3" fill="#E2765A" />
        <path d="M40 45c2 1.5 6 1.5 8 0" stroke="#5C2E18" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <g fill="none" stroke="#B9730C" strokeWidth="2.4" strokeLinecap="round"><path d="M68 30c3 3 3 9 0 12" /><path d="M74 25c5 5 5 17 0 22" /><path d="M80 20c7 7 7 25 0 32" opacity=".6" /></g>
      </>
    ),
    3: (
      <>
        <circle cx="82" cy="16" r="20" fill="#F7C6B5" />
        <path d="M4 80c0-14 7-22 18-22s18 8 18 22z" fill="#E2765A" />
        <circle cx="22" cy="44" r="10.5" fill="#B37650" />
        <path d="M11.5 45c0-8 4.5-12 10.5-12s10.5 4 10.5 12c-2-4-5-6.5-10.5-6.5S13.5 41 11.5 45z" fill={INK} />
        <path d="M54 80c0-14 7-22 18-22s18 8 18 22z" fill="#fff" />
        <path d="M68 58l4 7 4-7z" fill="#2A9D8F" />
        <circle cx="72" cy="44" r="10.5" fill="#B97D54" />
        <path d="M61.5 43c0-7 4.5-11 10.5-11s10.5 4 10.5 11c-2.5-3-5.5-5-10.5-5s-8 2-10.5 5z" fill={INK} />
        <path d="M47 30c-3-4-9-3-9 2 0 5 9 10 9 10s9-5 9-10c0-5-6-6-9-2z" fill="#E2765A" />
        <path d="M38 66c4-3 14-3 18 0" stroke="#B9730C" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </>
    ),
  }[n];
  return (
    <svg viewBox="0 0 94 74" className={className} width="100%" height="100%" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      {art}
    </svg>
  );
}

// =====================================================================================
// "What happens next" on the visit pass (48x48)
// =====================================================================================
const NEXT_ART = {
  wait: (
    <>
      <circle cx="24" cy="26" r="18" fill="#FCE2AE" />
      <path d="M14 22h20v8H14z" fill="#0F6E68" />
      <rect x="14" y="12" width="20" height="11" rx="3" fill="#2A9D8F" />
      <path d="M16 30v8M32 30v8" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  listens: (
    <>
      <circle cx="24" cy="26" r="18" fill="#CDEBE5" />
      <path d="M11 28a13 13 0 0 1 26 0" fill="none" stroke={INK} strokeWidth="3" />
      <rect x="8" y="26" width="7" height="12" rx="3.5" fill="#E2765A" />
      <rect x="33" y="26" width="7" height="12" rx="3.5" fill="#E2765A" />
      <path d="M20 30v5M24 28v9M28 30v5" stroke="#0F6E68" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  called: (
    <>
      <circle cx="24" cy="26" r="18" fill="#FAD3C4" />
      <path d="M15 32v-8a9 9 0 0 1 18 0v8l2 3H13z" fill="#F2A93B" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M21 38a3 3 0 0 0 6 0" fill="none" stroke={INK} strokeWidth="2.2" />
      <path d="M8 18l3 2M40 18l-3 2M24 8v3" stroke="#E2765A" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  video: (
    <>
      <circle cx="24" cy="26" r="18" fill="#DCEBF4" />
      <rect x="15" y="9" width="18" height="31" rx="4" fill="#fff" stroke={INK} strokeWidth="2.2" />
      <rect x="18" y="13" width="12" height="17" rx="2" fill="#CDEBE5" />
      <circle cx="24" cy="19.5" r="3" fill="#B97D54" />
      <path d="M19.5 30a4.5 4.5 0 0 1 9 0z" fill="#fff" />
      <path d="M21.5 35.5h5" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      <path d="M37 12c2 2 2 6 0 8M40 9c3.5 3.5 3.5 10.5 0 14" fill="none" stroke="#2A9D8F" strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
};
export const NEXT_KINDS = Object.keys(NEXT_ART);
export function NextPicture({ kind = 'wait', size = 40, className }) {
  return (
    <svg viewBox="0 0 48 48" className={className} {...svgProps(size)}>
      {NEXT_ART[kind] || NEXT_ART.wait}
    </svg>
  );
}

// =====================================================================================
// People
// =====================================================================================
export function DoctorAvatar({ gender = 'm', size = 52, className }) {
  const f = gender === 'f';
  return (
    <svg viewBox="0 0 48 48" className={className} {...svgProps(size)}>
      <rect width="48" height="48" fill={f ? '#FCE7BF' : '#CDEBE5'} />
      <path d="M8 50c0-10 7-16 16-16s16 6 16 16z" fill="#fff" />
      <path d="M19.5 34.5l4.5 7 4.5-7z" fill={f ? '#E2765A' : '#2A9D8F'} />
      <path d="M17 35.5v5a4 4 0 0 0 8 0" fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="25" cy="41" r="1.4" fill={INK} />
      <rect x="20.5" y="28" width="7" height="7" fill={f ? '#A86E47' : '#B07850'} />
      {f ? (
        <>
          <circle cx="24" cy="21" r="9" fill="#B37650" />
          <path d="M14.5 22c0-7 4-11.5 9.5-11.5S33.5 15 33.5 22c-1.5-4-4.5-6.5-9.5-6.5-4.5 0-7.5 2.5-9.5 6.5z" fill={INK} />
          <circle cx="24" cy="10" r="3.6" fill={INK} />
          <path d="M19 23.5c.6.7 1.5 1 2.4 1M26.6 24.5c.9 0 1.8-.3 2.4-1" fill="none" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
          <path d="M21.5 27.3c1.5 1 3.5 1 5 0" fill="none" stroke="#5C2E18" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="24" cy="18.4" r=".9" fill="#C3261F" />
        </>
      ) : (
        <>
          <circle cx="24" cy="21" r="9" fill="#B97D54" />
          <path d="M15 20c0-6 4-9.5 9-9.5s9 3.5 9 9.5c-1.5-3-4-4.5-6.5-4.5-3 0-6 1.5-11.5 4.5z" fill={INK} />
          <path d="M18.5 23.5c.6.8 1.6 1.2 2.6 1.2M26.9 24.7c1 0 2-.4 2.6-1.2" fill="none" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
          <path d="M21.5 27.5c1.5 1 3.5 1 5 0" fill="none" stroke="#5C2E18" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function ClinicScene({ className }) {
  const id = useId().replace(/:/g, '');
  const kIn = kolamPath(7, 4.6, 8, 0, 360);
  const kOut = kolamPath(16, 2.6, 16, Math.PI / 16, 480);
  return (
    <svg viewBox="0 0 358 262" preserveAspectRatio="xMidYMax slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#D9EFEA" /><stop offset=".7" stopColor="#FFF3E2" /></linearGradient>
        <radialGradient id={`${id}sun`}><stop offset="0" stopColor="#FFD58A" /><stop offset="1" stopColor="#FFD58A" stopOpacity="0" /></radialGradient>
      </defs>
      <rect width="358" height="262" fill={`url(#${id}sky)`} />
      <circle cx="300" cy="150" r="70" fill={`url(#${id}sun)`} />
      <circle cx="300" cy="150" r="30" fill="#F7B54A" />
      <circle cx="292" cy="142" r="10" fill="#FFD58A" opacity=".7" />
      <g fill="#fff" opacity=".9">
        <path d="M30 150a12 12 0 0 1 22-6 9 9 0 0 1 14 7H30z" />
        <path d="M228 120a10 10 0 0 1 18-5 8 8 0 0 1 12 6h-30z" opacity=".8" />
      </g>
      <path d="M-10 205c50-30 110-34 170-14s120 20 210-16v90H-10z" fill="#BFE2D8" />
      <path d="M-10 222c70-16 150-8 220 2s110 4 160-8v60H-10z" fill="#F6DDC3" />
      <path d="M186 228c-10 12-40 20-90 34h70c18-12 30-22 34-34z" fill="#FBEBD8" />
      {/* tree */}
      <rect x="68" y="168" width="7" height="42" rx="3" fill="#9A6B4A" />
      <circle cx="72" cy="160" r="24" fill="#2A9D8F" /><circle cx="58" cy="172" r="15" fill="#3CAE9C" /><circle cx="88" cy="170" r="16" fill="#238A7E" />
      <circle cx="64" cy="152" r="5" fill="#F2A93B" opacity=".85" /><circle cx="82" cy="164" r="4" fill="#E2765A" opacity=".8" />
      {/* clinic */}
      <rect x="128" y="150" width="128" height="78" rx="8" fill="#FFFDF8" />
      <rect x="128" y="214" width="128" height="14" fill="#F3E3CF" />
      <path d="M120 156l72-38 72 38z" fill="#E2765A" stroke="#E2765A" strokeWidth="8" strokeLinejoin="round" />
      <path d="M134 152l58-30 58 30" fill="none" stroke="#C85F44" strokeWidth="2" opacity=".5" />
      <circle cx="192" cy="141" r="11" fill="#fff" />
      <path d="M192 135v12M186 141h12" stroke="#0F6E68" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M172 176h40v8a5 5 0 0 1-10 0 5 5 0 0 1-10 0 5 5 0 0 1-10 0 5 5 0 0 1-10 0z" fill="#F2A93B" />
      <path d="M182 176v8a5 5 0 0 1-10 0v-8zM202 176v8a5 5 0 0 1-10 0v-8z" fill="#fff" opacity=".85" />
      <path d="M177 228v-32a15 15 0 0 1 30 0v32z" fill="#0F6E68" />
      <path d="M192 196v32" stroke="#0A5450" strokeWidth="2" />
      <circle cx="187" cy="212" r="1.6" fill="#FFD58A" /><circle cx="197" cy="212" r="1.6" fill="#FFD58A" />
      <rect x="140" y="170" width="24" height="24" rx="5" fill="#CDEBE5" /><path d="M152 170v24M140 182h24" stroke="#fff" strokeWidth="2.5" />
      <rect x="220" y="170" width="24" height="24" rx="5" fill="#CDEBE5" /><path d="M232 170v24M220 182h24" stroke="#fff" strokeWidth="2.5" />
      <rect x="140" y="194" width="24" height="5" rx="2" fill="#E2765A" opacity=".7" /><rect x="220" y="194" width="24" height="5" rx="2" fill="#E2765A" opacity=".7" />
      <g fill="#2A9D8F"><circle cx="146" cy="193" r="3" /><circle cx="152" cy="192" r="3.4" /><circle cx="158" cy="193" r="3" /><circle cx="226" cy="193" r="3" /><circle cx="232" cy="192" r="3.4" /><circle cx="238" cy="193" r="3" /></g>
      {/* the kolam at the doorstep: Aarogya's welcome, lying flat on the ground */}
      <g transform="translate(184 241) scale(1 .36)">
        <circle r="26" fill="#FFF6EA" opacity=".9" />
        <path d={kOut} fill="none" stroke="#0F6E68" strokeWidth="1.4" />
        <path d={kIn} fill="none" stroke="#0F6E68" strokeWidth="1.5" />
        {ring(8, 11).map(([x, y], i) => <circle key={`a${i}`} cx={x} cy={y} r="1.5" fill="#F2A93B" />)}
        {ring(16, 22, Math.PI / 16).map(([x, y], i) => <circle key={`b${i}`} cx={x} cy={y} r="1.3" fill="#E2765A" />)}
        <circle r="2" fill="#F2A93B" />
      </g>
      {/* pot plant */}
      <path d="M262 214h16l-2 14h-12z" fill="#C85F44" />
      <path d="M270 214c-6-10-4-18 0-22 4 4 6 12 0 22zM270 214c-10-4-12-10-10-15 5 1 9 6 10 15zM270 214c10-4 12-10 10-15-5 1-9 6-10 15z" fill="#2A9D8F" />
      {/* a grandmother walking in */}
      <g transform="translate(116 186)">
        <path d="M-2 44l2-14" stroke="#7B5136" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M6 18c-6 2-9 12-10 26h22c0-12-4-24-12-26z" fill="#F2A93B" />
        <path d="M4 18c4 0 9 4 10 12-4-4-8-6-12-6z" fill="#E2765A" />
        <path d="M-4 44h22" stroke="#E2765A" strokeWidth="3" />
        <circle cx="8" cy="11" r="6" fill="#A86E47" />
        <path d="M2 10c0-5 3-7.5 6.5-7.5S14 5 14 9c-2-2-5-3-8-2.5z" fill="#D9D2CB" /><circle cx="14" cy="6" r="2.8" fill="#D9D2CB" />
        <path d="M2 22c-3 3-4 8-4 10" stroke="#A86E47" strokeWidth="3" strokeLinecap="round" />
      </g>
      <g fill="none" stroke="#5E514A" strokeWidth="1.6" strokeLinecap="round" opacity=".55"><path d="M250 98q4-4 8 0q4-4 8 0" /><path d="M268 108q3-3 6 0q3-3 6 0" /></g>
    </svg>
  );
}

/** Emergency: an ambulance in a soft halo. 220x170. */
export function AmbulancePicture({ className }) {
  return (
    <svg viewBox="0 0 220 170" className={className} aria-hidden="true">
      <circle cx="110" cy="88" r="80" fill="#FBD3CB" opacity=".7" />
      <circle cx="110" cy="88" r="62" fill="#fff" />
      <g transform="translate(46 58)">
        <path d="M6 14h70l26 18v34H6z" fill="#fff" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <path d="M76 14l26 18H76z" fill="#CDEBE5" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        <rect x="6" y="46" width="96" height="8" fill="#C3261F" />
        <path d="M36 22v18M27 31h18" stroke="#C3261F" strokeWidth="6" strokeLinecap="round" />
        <rect x="32" y="4" width="16" height="10" rx="3" fill="#C3261F" stroke={INK} strokeWidth="2.5" />
        <circle cx="26" cy="68" r="9" fill={INK} /><circle cx="26" cy="68" r="3.5" fill="#fff" />
        <circle cx="82" cy="68" r="9" fill={INK} /><circle cx="82" cy="68" r="3.5" fill="#fff" />
        <path d="M28 0l-5-5M40 -2v-6M52 0l5-5" stroke="#F2A93B" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** Confirm screen title: a clipboard with ticks and a marigold sparkle. 56x56. */
export function ClipboardPicture({ size = 52, className }) {
  return (
    <svg viewBox="0 0 56 56" className={className} {...svgProps(size)}>
      <circle cx="26" cy="31" r="23" fill="#FCE7BF" />
      <rect x="13" y="10" width="26" height="36" rx="5" fill="#fff" stroke={INK} strokeWidth="2.4" />
      <rect x="19.5" y="6.5" width="13" height="7" rx="2.5" fill="#F2A93B" stroke={INK} strokeWidth="2.2" />
      <path d="M18 23l3 3 5-5M18 34l3 3 5-5" fill="none" stroke="#0F6E68" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M29.5 24.5h5M29.5 35.5h5" stroke="#C9B6A3" strokeWidth="2.4" strokeLinecap="round" />
      <Sparkle x={45} y={10} s={0.75} />
    </svg>
  );
}

/** "Your words reached the doctor": a paper plane in a teal disc. 40x40. */
export function SentPicture({ size = 40, className }) {
  return (
    <svg viewBox="0 0 40 40" className={className} {...svgProps(size)}>
      <circle cx="20" cy="20" r="19" fill="#CDEBE5" />
      <path d="M9 20l22-9-6 20-6-7z" fill="#fff" stroke="#0F6E68" strokeWidth="2" strokeLinejoin="round" />
      <path d="M19 24l12-13" stroke="#0F6E68" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Follow-up check-in hero: a medicine strip and a calendar with ticks. 120x90. */
export function MedicinePicture({ className }) {
  return (
    <svg viewBox="0 0 120 90" className={className} aria-hidden="true">
      <circle cx="84" cy="50" r="34" fill="#CDEBE5" />
      <circle cx="30" cy="66" r="22" fill="#FCE2AE" />
      <g transform="rotate(-12 44 48)">
        <rect x="14" y="28" width="60" height="36" rx="7" fill="#fff" stroke={INK} strokeWidth="2.4" />
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <ellipse cx={28 + i * 16} cy="40" rx="5.5" ry="4.2" fill={i === 2 ? '#F6EADB' : '#F6B19C'} stroke={INK} strokeWidth="1.8" />
            <ellipse cx={28 + i * 16} cy="54" rx="5.5" ry="4.2" fill="#F6B19C" stroke={INK} strokeWidth="1.8" />
          </g>
        ))}
      </g>
      <rect x="70" y="20" width="38" height="40" rx="6" fill="#fff" stroke={INK} strokeWidth="2.4" />
      <path d="M70 30h38" stroke={INK} strokeWidth="2.4" />
      <path d="M70 30v-4a6 6 0 0 1 6-6h26a6 6 0 0 1 6 6v4z" fill="#F2A93B" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M78 38l2.4 2.4 4-4M92 38l2.4 2.4 4-4M78 49l2.4 2.4 4-4" fill="none" stroke="#0F6E68" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="96" cy="50" r="3" fill="none" stroke="#E2765A" strokeWidth="2" />
    </svg>
  );
}

/** Check-in outcome pictures (48x48): taken, missed, side_effect, worse. */
const STATUS_ART = {
  taken: (
    <>
      <circle cx="24" cy="24" r="20" fill="#D2EFDD" />
      <g transform="rotate(-40 22 24)"><rect x="10" y="19" width="24" height="11" rx="5.5" fill="#fff" stroke={INK} strokeWidth="2.2" /><path d="M22 19h6.5a5.5 5.5 0 0 1 0 11H22z" fill="#2A9D8F" stroke={INK} strokeWidth="2.2" /></g>
      <circle cx="35" cy="34" r="7" fill="#2E9A63" /><path d="M31.8 34.2l2.2 2.2 4-4" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  missed: (
    <>
      <circle cx="24" cy="24" r="20" fill="#FCE2AE" />
      <g transform="rotate(-40 22 24)"><rect x="10" y="19" width="24" height="11" rx="5.5" fill="#fff" stroke={INK} strokeWidth="2.2" strokeDasharray="4 3" /></g>
      <circle cx="34" cy="33" r="8" fill="#fff" stroke={INK} strokeWidth="2.2" /><path d="M34 29.5V33l2.5 1.5" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  side_effect: (
    <>
      <circle cx="24" cy="24" r="20" fill="#FAD3C4" />
      <g transform="rotate(-40 22 24)"><rect x="10" y="19" width="24" height="11" rx="5.5" fill="#fff" stroke={INK} strokeWidth="2.2" /><path d="M22 19h6.5a5.5 5.5 0 0 1 0 11H22z" fill="#F6B19C" stroke={INK} strokeWidth="2.2" /></g>
      <path d="M30 36l3-4 3 4 3-4" fill="none" stroke="#A43E25" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  worse: (
    <>
      <circle cx="24" cy="24" r="20" fill="#FAD3C4" />
      <g fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 32l8-8 6 4.6L36 15" /><path d="M28 15h8v8" /></g>
    </>
  ),
};
/** The phone-and-pill picture from mock A: Aarogya calls to check on the medicine. */
export function CheckinPicture({ className = '' }) {
  return (
    <svg viewBox="0 0 120 90" className={className} aria-hidden focusable="false">
      <circle cx="60" cy="50" r="38" fill="#FCE7BF" />
      <rect x="34" y="20" width="36" height="58" rx="8" fill="#fff" stroke="#2B2320" strokeWidth="2.4" />
      <rect x="40" y="28" width="24" height="36" rx="3" fill="#CDEBE5" />
      <path d="M46 46l4 4 8-8" fill="none" stroke="#0F6E68" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(70 40) rotate(-35)">
        <rect x="0" y="0" width="30" height="13" rx="6.5" fill="#fff" stroke="#2B2320" strokeWidth="2.2" />
        <path d="M15 0h8.5a6.5 6.5 0 0 1 0 13H15z" fill="#E2765A" stroke="#2B2320" strokeWidth="2.2" />
      </g>
      <path d="M80 16q6-6 12 0M84 10q10-9 20 0" fill="none" stroke="#B9730C" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function StatusPicture({ status, size = 44, className }) {
  return (
    <svg viewBox="0 0 48 48" className={className} {...svgProps(size)}>
      {STATUS_ART[status] || STATUS_ART.taken}
    </svg>
  );
}

// =====================================================================================
// UI glyphs (24x24, currentColor), bold and round to match the drawings
// =====================================================================================
const G = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' };
const GLYPHS = {
  mic: <g {...G} strokeWidth="2.2"><rect x="8.5" y="3" width="7" height="12" rx="3.5" fill="currentColor" /><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5V21" /></g>,
  micOff: <g {...G} strokeWidth="2.2"><path d="M15.5 10V6.5a3.5 3.5 0 0 0-6.6-1.6M8.5 9v2.5a3.5 3.5 0 0 0 5.6 2.8M5 11.5a7 7 0 0 0 11.3 5.5M19 11.5c0 .8-.1 1.5-.4 2.2M12 18.5V21M4 4l16 16" /></g>,
  dots: <g fill="currentColor"><circle cx="5.5" cy="12" r="2.4" /><circle cx="12" cy="12" r="2.4" /><circle cx="18.5" cy="12" r="2.4" /></g>,
  speaker: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" {...G} strokeWidth="2.1" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" {...G} strokeWidth="2.8" />,
  pencil: <g {...G} strokeWidth="2.1"><path d="M15.5 4.5l4 4L9 19l-5 1 1-5z" /><path d="M13.5 6.5l4 4" /></g>,
  shield: <g {...G} strokeWidth="2"><path d="M12 3l7.5 3v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6z" /><path d="M8.8 12l2.3 2.3 4.2-4.3" /></g>,
  talk: <g {...G} strokeWidth="2"><path d="M4 5.5h16v10H11l-4.5 3.5v-3.5H4z" /><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" strokeWidth="2.8" /></g>,
  clinic: <g {...G} strokeWidth="2"><path d="M4 20V9l8-5 8 5v11z" /><path d="M12 9v5M9.5 11.5h5" /><path d="M10 20v-3h4v3" /></g>,
  video: <g {...G} strokeWidth="2"><rect x="3" y="6.5" width="12.5" height="11" rx="2.5" /><path d="M15.5 10.5l5-3v9l-5-3z" /></g>,
  phone: <path d="M6.6 3.5h2.6l1.6 4.4-2.1 1.5a11 11 0 0 0 5.9 5.9l1.5-2.1 4.4 1.6v2.6a2 2 0 0 1-2.2 2C10.9 18.8 5.2 13.1 4.6 5.7a2 2 0 0 1 2-2.2z" fill="currentColor" />,
  person: <g {...G} strokeWidth="2.1"><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6" /></g>,
  play: <path d="M8 5.2v13.6a1 1 0 0 0 1.5.9l10.6-6.8a1 1 0 0 0 0-1.7L9.5 4.3A1 1 0 0 0 8 5.2z" fill="currentColor" />,
  pause: <g fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.5" /><rect x="13.5" y="5" width="4" height="14" rx="1.5" /></g>,
  bell: <g {...G} strokeWidth="2"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></g>,
  refresh: <g {...G} strokeWidth="2.2"><path d="M19 12a7 7 0 1 1-2.1-5" /><path d="M19 4.5V9h-4.5" /></g>,
  ear: <g {...G} strokeWidth="2"><path d="M7 9.5a5.5 5.5 0 0 1 11 0c0 3-2.5 4-3.5 5.5S13.5 20 11 20c-1.7 0-2.8-1-3.2-2.2" /><path d="M10 10a2.5 2.5 0 0 1 5 0c0 1.5-1.5 2-1.5 3" /></g>,
  keyboard: <g {...G} strokeWidth="2"><rect x="2.5" y="6" width="19" height="12" rx="3" /><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M8 14h8" strokeWidth="2.4" /></g>,
  send: <g {...G} strokeWidth="2.2"><path d="M4 12l16-7-5 15-3-6z" fill="currentColor" fillOpacity=".15" /><path d="M12 14l8-9" /></g>,
  close: <path d="M6 6l12 12M18 6L6 18" {...G} strokeWidth="2.4" />,
  arrow: <path d="M4 12h14M13 6l6 6-6 6" {...G} strokeWidth="2.4" />,
  back: <path d="M20 12H6M11 6l-6 6 6 6" {...G} strokeWidth="2.4" />,
  volumeOff: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><path d="M16 9.5l5 5M21 9.5l-5 5" {...G} strokeWidth="2.1" /></>,
  calendar: <g {...G} strokeWidth="2"><rect x="4" y="5.5" width="16" height="15" rx="3" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></g>,
  pill: <g {...G} strokeWidth="2" transform="rotate(-40 12 12)"><rect x="3.5" y="8.5" width="17" height="7" rx="3.5" /><path d="M12 8.5v7" /></g>,
  menu: <g fill="currentColor"><circle cx="6" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="18" cy="12" r="1.8" /></g>,
  alert: <g {...G} strokeWidth="2.1"><path d="M12 4l9 15.5H3z" /><path d="M12 10v4M12 17h.01" strokeWidth="2.6" /></g>,
  home: <g {...G} strokeWidth="2.1"><path d="M4 11l8-6.5 8 6.5" /><path d="M6 9.5V20h12V9.5" /><path d="M10 20v-5h4v5" /></g>,
  logout: <g {...G} strokeWidth="2.1"><path d="M10 4.5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4" /><path d="M14 8l4 4-4 4M18 12H9" /></g>,
  hangup: <path d="M3.2 13.6c4.9-4.4 12.7-4.4 17.6 0l-1.4 3.1-4-1.2-.2-2.6a9.5 9.5 0 0 0-6.4 0l-.2 2.6-4 1.2z" fill="currentColor" />,
  lock: <g {...G} strokeWidth="2.1"><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /><path d="M12 14.5v2.5" /></g>,
  plus: <path d="M12 5v14M5 12h14" {...G} strokeWidth="2.4" />,
  backspace: <g {...G} strokeWidth="2"><path d="M8.5 5.5H20v13H8.5L3 12z" /><path d="M11.5 9.5l5 5M16.5 9.5l-5 5" /></g>,
  heart: <path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" fill="currentColor" />,
};
export const GLYPH_NAMES = Object.keys(GLYPHS);
export function Glyph({ name, size = 22, className, title, strokeWidth }) {
  return (
    <svg viewBox="0 0 24 24" className={className} {...svgProps(size, title)} style={{ flex: 'none', strokeWidth }}>
      <Title t={title} />
      {GLYPHS[name] || null}
    </svg>
  );
}

/** The Aarogya mark: a tiny four-loop kolam with marigold dots (the voice, at rest). */
export function BrandMark({ size = 30, className }) {
  return (
    <svg viewBox="0 0 40 40" className={className} {...svgProps(size)}>
      <rect width="40" height="40" rx="10" fill="#0B9E3A" />
      <path d="M20 9c-7.2 0-13 4.5-13 10 0 3.1 1.8 5.8 4.7 7.7L10.5 32l5.6-3.3c1.2.3 2.5.4 3.9.4 7.2 0 13-4.5 13-10S27.2 9 20 9z" fill="#fff" />
      <path d="M12.5 19.5h3.5l2-4 3 8 2-4h4.5" fill="none" stroke="#0B9E3A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// =====================================================================================
// v3: the patient side (My health)
// =====================================================================================
/** Time of day for a dose (48x48): morning sun over the hills, afternoon high sun, night moon and stars. */
const SLOT_ART = {
  morning: (
    <>
      <circle cx="24" cy="24" r="21" fill="#FCE7BF" />
      <circle cx="24" cy="29" r="9" fill="#F2A93B" stroke={INK} strokeWidth="2.2" />
      <g stroke="#C47F12" strokeWidth="2.2" strokeLinecap="round"><path d="M24 13v3.5M12.5 18l2.5 2.5M35.5 18 33 20.5M9 28.5h3.5M35.5 28.5H39" /></g>
      <path d="M5 33c6-4 11-4 19 0s13 4 19 0v6a21 21 0 0 1-38 0z" fill="#9ED3C6" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
    </>
  ),
  afternoon: (
    <>
      <circle cx="24" cy="24" r="21" fill="#FDE2CC" />
      <circle cx="24" cy="22" r="8.5" fill="#F2A93B" stroke={INK} strokeWidth="2.2" />
      <g stroke="#C47F12" strokeWidth="2.2" strokeLinecap="round"><path d="M24 7.5v3.5M24 33v3.5M9.5 22H13M35 22h3.5M13.7 11.7l2.5 2.5M31.8 29.8l2.5 2.5M34.3 11.7l-2.5 2.5M16.2 29.8l-2.5 2.5" /></g>
    </>
  ),
  night: (
    <>
      <circle cx="24" cy="24" r="21" fill="#D6E2F2" />
      <path d="M28.5 11.5a12 12 0 1 0 8 19.5 10 10 0 0 1-8-19.5z" fill="#FFF4D6" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
      <g fill="#F2A93B"><circle cx="13" cy="14" r="1.8" /><circle cx="36" cy="14" r="1.4" /><circle cx="11" cy="31" r="1.2" /></g>
    </>
  ),
};
export function SlotPicture({ slot = 'morning', size = 44, className }) {
  return (
    <svg viewBox="0 0 48 48" className={className} {...svgProps(size)} style={{ flex: 'none' }}>
      {SLOT_ART[slot] || SLOT_ART.morning}
    </svg>
  );
}

/** "My health" door: a heart in a hand-drawn medicine box with a tablet beside it. 56x56. */
export function HealthPicture({ size = 52, className }) {
  return (
    <svg viewBox="0 0 56 56" className={className} {...svgProps(size)} style={{ flex: 'none' }}>
      <circle cx="28" cy="29" r="25" fill="#FAD3C4" />
      <rect x="12" y="17" width="28" height="26" rx="6" fill="#fff" stroke={INK} strokeWidth="2.4" />
      <path d="M19 17v-3.5a2.5 2.5 0 0 1 2.5-2.5h9a2.5 2.5 0 0 1 2.5 2.5V17" fill="none" stroke={INK} strokeWidth="2.4" />
      <path d="M26 37s-7-4.2-7-9a3.8 3.8 0 0 1 7-2 3.8 3.8 0 0 1 7 2c0 4.8-7 9-7 9z" fill="#E2765A" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <g transform="translate(37 34) rotate(-40)">
        <rect x="0" y="0" width="16" height="8" rx="4" fill="#fff" stroke={INK} strokeWidth="2" />
        <path d="M8 0h4a4 4 0 0 1 0 8H8z" fill="#2A9D8F" stroke={INK} strokeWidth="2" />
      </g>
    </svg>
  );
}

/** Aarogya calling (incoming check-in): a phone with sound rings and the brand's kolam dots. 120x96. */
export function CallingPicture({ className = '' }) {
  return (
    <svg viewBox="0 0 120 96" className={className} aria-hidden focusable="false">
      <circle cx="60" cy="52" r="40" fill="#CDEBE5" />
      <rect x="40" y="18" width="40" height="68" rx="9" fill="#fff" stroke={INK} strokeWidth="2.4" />
      <rect x="46" y="27" width="28" height="44" rx="4" fill="#FFF4E0" />
      {ring(4, 9, Math.PI / 4).map(([x, y], i) => <circle key={i} cx={60 + x} cy={46 + y} r="2.6" fill="#F2A93B" />)}
      <circle cx="60" cy="46" r="3.2" fill="#E2765A" />
      <path d="M53 60h14" stroke="#0F6E68" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M86 30q7-7 14 0M90 22q12-10 24 0M34 30q-7-7-14 0M30 22q-12-10-24 0" fill="none" stroke="#0F6E68" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** Empty "My visits": a calendar page with a doctor's cross. 56x56. */
export function VisitsPicture({ size = 52, className }) {
  return (
    <svg viewBox="0 0 56 56" className={className} {...svgProps(size)} style={{ flex: 'none' }}>
      <circle cx="28" cy="30" r="24" fill="#D6E7F2" />
      <rect x="12" y="14" width="32" height="30" rx="6" fill="#fff" stroke={INK} strokeWidth="2.4" />
      <path d="M12 22h32" stroke={INK} strokeWidth="2.4" />
      <path d="M12 22v-2a6 6 0 0 1 6-6h20a6 6 0 0 1 6 6v2z" fill="#E2765A" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M20 10.5v6M36 10.5v6" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M28 27.5v10M23 32.5h10" stroke="#0F6E68" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
