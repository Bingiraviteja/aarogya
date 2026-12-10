// Chat bubbles. NurseSays = logo + left bubble (text from the i18n nurse lines). PatientSays = right bubble.
import React from 'react';
import { C } from './tokens.js';
import { Logo } from './Logo.jsx';
import { Icon } from './Icon.jsx';
import { useNurse, useLang, fontFor } from '../i18n/index.js';

/**
 * <NurseSays k="Consent.record" />                 → line in the patient's language + script
 * <NurseSays k="Turn.go" vars={{ name, room }} />
 * <NurseSays>Literal text</NurseSays>              → for AI replies already in the right language
 */
export function NurseSays({ k, vars, children, maxWidth = 290, logoSize = 32, style, bubbleStyle, testid }) {
  const n = useNurse();
  const { lang, script } = useLang();
  const text = k ? n(k, vars) : children;
  return (
    <div data-testid={testid} style={{ display: 'flex', alignItems: 'flex-end', gap: 8, alignSelf: 'flex-start', ...style }}>
      <Logo size={logoSize} label="Aarogya nurse" />
      <div
        lang={k ? lang : undefined}
        style={{
          maxWidth, boxSizing: 'border-box', padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: '14px 14px 14px 4px',
          background: C.white, fontSize: 16, lineHeight: 1.5, fontFamily: k ? fontFor(lang, script) : undefined, ...bubbleStyle,
        }}
      >
        {text}
      </div>
    </div>
  );
}

export function PatientSays({ children, maxWidth = 262, avatar = true, style }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, alignSelf: 'flex-end', ...style }}>
      <div style={{ maxWidth, boxSizing: 'border-box', padding: '10px 14px', borderRadius: '14px 14px 4px 14px', background: C.tint2, fontSize: 16, lineHeight: 1.5 }}>
        {children}
      </div>
      {avatar ? (
        <div role="img" aria-label="You" style={{ width: 32, height: 32, borderRadius: 16, background: C.dark, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icon name="user" size={18} color="#FFFFFF" strokeWidth={2} />
        </div>
      ) : null}
    </div>
  );
}

/** Chat message list item for Talk / TypeChat: {who:'nurse'|'patient', text}. */
export function ChatLine({ who, text }) {
  return who === 'nurse' ? <NurseSays maxWidth={262}>{text}</NurseSays> : <PatientSays>{text}</PatientSays>;
}
