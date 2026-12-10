// Screen: the phone column (max-width 480 px, centred, 100dvh, safe areas, scrolls).
// TopBar: round back button + title (+ sub line) as on every wireframe.
import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { C, FONT, T } from './tokens.js';
import { Icon } from './Icon.jsx';

/**
 * <Screen bg="#FFFFFF" gap={16} pad={24}> … </Screen>
 * Children lay out in a column like the 390×844 wireframe frame; a <Spacer/> (flex-grow) pushes the
 * bottom buttons down, and long content scrolls the page.
 */
export function Screen({ children, bg = C.white, gap = 16, pad = 24, padTop, center = false, style, testid, ...rest }) {
  useEffect(() => {
    const prev = document.body.style.background;
    document.body.style.background = bg;
    return () => { document.body.style.background = prev; };
  }, [bg]);
  const top = padTop ?? pad;
  return (
    <div
      data-testid={testid}
      style={{
        width: '100%', maxWidth: 480, margin: '0 auto', minHeight: '100dvh', boxSizing: 'border-box',
        padding: `calc(${top}px + env(safe-area-inset-top)) calc(${pad}px + env(safe-area-inset-right)) calc(${pad}px + env(safe-area-inset-bottom)) calc(${pad}px + env(safe-area-inset-left))`,
        background: bg, color: C.text, fontFamily: FONT, display: 'flex', flexDirection: 'column', gap,
        position: 'relative', alignItems: center ? 'center' : undefined, ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}

/** Flexible empty space (the wireframes' `flex-grow: 1` div). */
export function Spacer({ min = 0 }) {
  return <div style={{ flexGrow: 1, minHeight: min }} />;
}

/** Round 48 px back button. `to` = path, or a function, or true for history back. */
export function BackButton({ to = true, label = 'Back', style, testid }) {
  const navigate = useNavigate();
  const s = {
    width: 48, height: 48, borderRadius: 24, border: `1px solid ${C.border}`, background: C.white, display: 'flex',
    alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', flexShrink: 0, padding: 0, cursor: 'pointer', ...style,
  };
  if (typeof to === 'string') {
    return <Link to={to} aria-label={label} style={s} data-testid={testid}><Icon name="back" /></Link>;
  }
  const onClick = typeof to === 'function' ? to : () => (window.history.length > 1 ? navigate(-1) : navigate('/'));
  return <button type="button" aria-label={label} onClick={onClick} style={s} data-testid={testid}><Icon name="back" /></button>;
}

/**
 * <TopBar back="/c/123/doctor" title="Your summary" sub="…" right={<…/>} />
 * brand: show "Aarogya" in dark green instead of a title (Talk / TypeChat).
 */
export function TopBar({ back, backLabel = 'Back', title, sub, right, brand = false, gap = 12, titleStyle, style }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap, ...style }}>
      {back !== undefined && back !== null && back !== false ? <BackButton to={back} label={backLabel} /> : null}
      {brand ? (
        <div style={{ flexGrow: 1, fontSize: 18, fontWeight: 600, color: C.dark }}>{typeof brand === 'string' ? brand : 'Aarogya'}</div>
      ) : (
        <div style={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {title ? <h1 style={{ ...T.h1, ...titleStyle }}>{title}</h1> : null}
          {sub ? <div style={T.sub}>{sub}</div> : null}
        </div>
      )}
      {right}
    </div>
  );
}

export default Screen;
