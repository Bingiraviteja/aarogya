// Design tokens from the wireframes (docs/SPEC.md → Shared UI).
export const C = {
  green: '#0B9E3A', // brand / icons / rings
  primary: '#0A8431', // primary button
  dark: '#0B6B2B', // links, dark green text
  darkHover: '#084F20',
  text: '#12261A',
  muted: '#4B5F52',
  border: '#D5EBDC',
  input: '#7FA98F',
  tint: '#F3FAF5',
  tint2: '#E3F4E8',
  danger: '#D92D20',
  dangerText: '#B42318',
  dangerTint: '#FDECEA',
  star: '#E8A317',
  starLine: '#8A6A0B',
  white: '#FFFFFF',
  offline: '#8A9A90',
  light: '#7BE0A0',
};

export const FONT = "'Poppins', 'Noto Sans', system-ui, sans-serif";

export const R = { button: 12, card: 16, cardSm: 14, round: 24 };

export const SHADOW = {
  sheet: '0 10px 30px rgba(18, 38, 26, 0.12)',
  toast: '0 10px 30px rgba(18, 38, 26, 0.25)',
  photo: '0 10px 30px rgba(11, 107, 43, 0.18)',
  bar: '0 6px 20px rgba(11, 107, 43, 0.08)',
};

/** Common text styles. */
export const T = {
  h1: { margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: C.text },
  h1Big: { margin: 0, fontSize: 26, fontWeight: 600, lineHeight: 1.3, color: C.text },
  h2: { margin: 0, fontSize: 16, fontWeight: 600, color: C.text },
  sub: { fontSize: 13, color: C.muted },
  body: { fontSize: 16, lineHeight: 1.5, color: C.muted },
  note: { fontSize: 13, lineHeight: 1.5, color: C.muted, textAlign: 'center' },
  label: { fontSize: 14, color: C.muted },
};

export const inputStyle = {
  height: 56, width: '100%', boxSizing: 'border-box', padding: '0 16px', border: `1px solid ${C.input}`, borderRadius: 12,
  background: C.white, fontFamily: 'inherit', fontSize: 17, color: C.text,
};
