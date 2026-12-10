// Single-select list with a green outline on the picked card (Schedule, DocSuggest, Hospital).
import React from 'react';
import { C } from './tokens.js';
import { Icon, DoneMark } from './Icon.jsx';

/**
 * <ChoiceCards
 *   options={[{ id, title, sub }]}  value={id} onChange={(id, option) => …}
 *   icon="clock"                    // leading icon (null for none)
 *   render={(option, selected) => <…/>}   // custom body (Hospital cards); replaces title/sub
 *   testid="schedule-slot"          // → data-testid="schedule-slot-<index>"
 * />
 */
export function ChoiceCards({ options = [], value, onChange, icon = 'clock', render, testid, gap = 12, minHeight = 68, radius = 14, padding = '10px 16px', style }) {
  return (
    <div role="group" style={{ display: 'flex', flexDirection: 'column', gap, ...style }}>
      {options.map((o, i) => {
        const selected = o.id === value;
        return (
          <button
            key={o.id ?? i}
            type="button"
            aria-pressed={selected}
            data-testid={testid ? `${testid}-${i}` : undefined}
            onClick={() => onChange?.(o.id, o)}
            disabled={o.disabled}
            style={{
              display: 'flex', alignItems: render ? 'stretch' : 'center', flexDirection: render ? 'column' : 'row', gap: render ? 10 : 12,
              minHeight, padding, border: `2px solid ${selected ? C.green : C.border}`, borderRadius: radius,
              background: selected ? C.tint : C.white, fontFamily: 'inherit', textAlign: 'left', color: C.text, cursor: 'pointer',
              width: '100%', boxSizing: 'border-box', opacity: o.disabled ? 0.5 : 1,
            }}
          >
            {render ? render(o, selected) : (
              <>
                {icon ? <Icon name={icon} size={22} color={C.green} /> : null}
                <span style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 17, fontWeight: 600 }}>{o.title}</span>
                  {o.sub ? <span style={{ fontSize: 14, color: C.muted }}>{o.sub}</span> : null}
                </span>
                {selected ? <DoneMark size={24} label="Selected" /> : null}
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Multi/single-select chips (DocRxEdit "Each time / When / Food / For"; Login "You are"). */
export function ChipGroup({ options = [], value, onChange, multi = false, testid, height = 52, style }) {
  const isOn = (v) => (multi ? (value || []).includes(v) : value === v);
  const toggle = (v) => {
    if (!multi) return onChange?.(v);
    const cur = value || [];
    onChange?.(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', ...style }}>
      {options.map((o, i) => {
        const v = typeof o === 'object' ? o.value : o;
        const label = typeof o === 'object' ? o.label : o;
        const on = isOn(v);
        return (
          <button key={String(v)} type="button" aria-pressed={on} data-testid={testid ? `${testid}-${i}` : undefined} onClick={() => toggle(v)}
            style={{ flex: '1 1 0', minWidth: 72, height, borderRadius: 12, border: on ? `2px solid ${C.green}` : `1px solid ${C.border}`,
              background: on ? C.tint : C.white, fontFamily: 'inherit', fontSize: 16, fontWeight: 600, color: C.text, cursor: 'pointer', padding: '0 8px' }}>
            {label}
          </button>
        );
      })}
    </div>
  );
}
