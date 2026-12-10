// The Cancel* screens (CancelCallback, CancelVisit, CancelOrder): red X circle, question, explanation,
// "No, keep …" primary + "Yes, cancel …" danger outline.
import React from 'react';
import { C } from './tokens.js';
import { Icon } from './Icon.jsx';
import { PrimaryButton, SecondaryButton } from './Buttons.jsx';
import { Screen } from './Screen.jsx';

/**
 * <ConfirmSheet title="Cancel the callback?" text="…"
 *   keepLabel="No, keep waiting" keepTo="/c/1/waiting"  (or onKeep)
 *   confirmLabel="Yes, cancel" onConfirm={async () => …} busy={…} error={…} testid="cancel-callback" />
 * Renders a whole Screen. testids: <testid>-keep, <testid>-confirm.
 */
export function ConfirmSheet({ title, text, keepLabel, keepTo, onKeep, confirmLabel, onConfirm, confirmTo, busy, error, icon = 'close', testid, children }) {
  return (
    <Screen>
      <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
        <div aria-hidden="true" style={{ width: 96, height: 96, borderRadius: 48, background: C.dangerTint, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={44} color={C.dangerText} strokeWidth={2} />
        </div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, lineHeight: 1.3, color: C.text }}>{title}</h1>
        {text ? <div style={{ fontSize: 16, lineHeight: 1.5, color: C.muted, maxWidth: 300 }}>{text}</div> : null}
        {children}
        {error ? <div role="alert" style={{ fontSize: 14, color: C.dangerText }}>{error}</div> : null}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <PrimaryButton to={keepTo} onClick={onKeep} testid={testid ? `${testid}-keep` : undefined}>{keepLabel}</PrimaryButton>
        <SecondaryButton tone="danger" to={confirmTo} onClick={onConfirm} loading={busy} testid={testid ? `${testid}-confirm` : undefined}>{confirmLabel}</SecondaryButton>
      </div>
    </Screen>
  );
}

export default ConfirmSheet;
