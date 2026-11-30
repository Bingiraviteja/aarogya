// Aarogya design tokens (docs/DESIGN_V2.md: direction A "Sunlit clinic" palette, B's kolam voice).
// Components use only these names.
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // ---- warm neutrals ----
        cream: { DEFAULT: '#FFFFFF', 2: '#F3FAF5' },
        peach: '#E3F4E8',
        paper: '#FFFFFF',
        sand: '#EEF6F0',
        line: { DEFAULT: '#D5EBDC', soft: '#E3F0E7', dash: '#BFDCC8' },
        ink: { DEFAULT: '#12261A', 2: '#3D5246', 3: '#4B5F52' }, // ink-3 clears 4.5:1 on the deepest peach of the background
        // ---- three hues, one meaning each ----
        teal: { DEFAULT: '#0A8431', deep: '#0B6B2B', mid: '#0B9E3A', light: '#8FD3A6', soft: '#D9F0E0', wash: '#F3FAF5' }, // your turn, primary
        mari: { DEFAULT: '#F2A93B', ink: '#8A5300', light: '#FFD58A', soft: '#FCE7BF', wash: '#FFF4E0' }, // thinking, warmth, "in clinic"
        coral: { DEFAULT: '#0B6B2B', ink: '#0B5A28', light: '#9CCFB0', soft: '#E3F4E8', wash: '#F3FAF5' }, // Aarogya speaking, "you"
        sky: { DEFAULT: '#3E8E6A', ink: '#1F5E43', soft: '#DDEFE5' }, // history, reports, "online"
        leaf: { DEFAULT: '#2E9A63', ink: '#1B6B42', soft: '#D2EFDD' }, // done / taken
        red: { DEFAULT: '#C3261F', deep: '#9E1C16', soft: '#FDE6E2', line: '#F2CFC8' }, // emergency only
        plum: { ink: '#1F5E43', soft: '#E3F4E8' }, // "second opinion" tag only
      },
      fontFamily: {
        // Resolved per script in index.css (:lang rules put the script's Baloo sibling first).
        sans: ['var(--font-ui)'],
        ui: ['var(--font-ui)'],
        display: ['var(--font-display)'],
      },
      fontSize: {
        // v2 scale. Every size carries an explicit line height (Baloo's "normal" is very tall).
        hero: ['2.125rem', { lineHeight: '1.3', fontWeight: '700' }], // 34
        say: ['1.75rem', { lineHeight: '1.45', fontWeight: '600' }], // 28  assistant's current line
        'say-2': ['1.5625rem', { lineHeight: '1.45', fontWeight: '600' }], // 25
        'say-3': ['1.375rem', { lineHeight: '1.5', fontWeight: '600' }], // 22
        'say-4': ['1.25rem', { lineHeight: '1.5', fontWeight: '600' }], // 20
        title: ['1.5rem', { lineHeight: '1.35', fontWeight: '700' }], // 24
        heading: ['1.25rem', { lineHeight: '1.35', fontWeight: '700' }], // 20
        lead: ['1.125rem', { lineHeight: '1.55', fontWeight: '500' }], // 18
        body: ['1.0625rem', { lineHeight: '1.55', fontWeight: '500' }], // 17
        'body-sm': ['0.9375rem', { lineHeight: '1.5', fontWeight: '500' }], // 15
        label: ['1rem', { lineHeight: '1.35', fontWeight: '700' }], // 16
        caption: ['0.84375rem', { lineHeight: '1.35', fontWeight: '600' }], // 13.5
        micro: ['0.75rem', { lineHeight: '1.3', fontWeight: '800' }], // 12  uppercase section labels (Latin only)
      },
      // tall: portrait tablet kiosk (bigger kolam and type). land: tablet or laptop held wide (two columns).
      // short: small phone. tiny: 200% zoom on a laptop and the like: the screen flows and scrolls as a page.
      // Keep in step with useViewport() in screens/Patient.jsx.
      screens: { tall: { raw: '(min-height: 980px)' }, land: { raw: '(min-width: 960px) and (min-aspect-ratio: 6/5)' }, short: { raw: '(max-height: 699px)' }, tiny: { raw: '(max-height: 559px)' } },
      borderRadius: { sm: '10px', md: '16px', lg: '22px', xl: '28px', '2xl': '34px' },
      boxShadow: {
        // Warm, layered shadows (light comes from above; shadows are brown, never grey).
        1: '0 1px 0 rgba(255,255,255,.9) inset, 0 3px 8px -5px rgba(18,38,26,.35)',
        2: '0 1px 0 #fff inset, 0 10px 18px -12px rgba(18,38,26,.35), 0 0 0 1px rgba(213,235,220,.9)',
        3: '0 1px 0 #fff inset, 0 24px 40px -26px rgba(18,38,26,.4), 0 0 0 1px #D5EBDC',
        lift: '0 22px 34px -18px rgba(18,38,26,.3)',
        ring: '0 0 0 4px rgba(11,158,58,.16), 0 8px 16px -8px rgba(10,132,49,.6)',
        teal: '0 1px 0 rgba(255,255,255,.25) inset, 0 14px 24px -14px rgba(10,107,43,.7)',
        red: '0 1px 0 rgba(255,255,255,.35) inset, 0 -4px 0 rgba(0,0,0,.18) inset, 0 22px 34px -16px rgba(176,32,26,.9)',
      },
      transitionDuration: { fast: '120ms', base: '200ms', slow: '320ms', text: '400ms', calm: '700ms' },
      transitionTimingFunction: {
        standard: 'cubic-bezier(.2,0,0,1)',
        out: 'cubic-bezier(0,0,.2,1)',
        'in-out': 'cubic-bezier(.4,0,.2,1)',
        spring: 'cubic-bezier(.2,1.6,.4,1)',
      },
    },
  },
  plugins: [],
};
