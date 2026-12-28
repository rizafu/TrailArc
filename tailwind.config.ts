import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{svelte,ts,js}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Barlow Condensed"', 'sans-serif'],
        sans: ['"IBM Plex Sans"', 'sans-serif'],
        body: ['"IBM Plex Sans"', 'sans-serif'],
        label: ['"IBM Plex Sans"', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'monospace'],
      },
      borderRadius: {
        none: '0px',
        sm: '4px',
        DEFAULT: '6px',
        md: '8px',
        lg: '10px',
        full: '9999px',
      },
      spacing: {
        'gutter-xs': '4px',
        'gutter-sm': '8px',
        'gutter-md': '12px',
        'gutter-lg': '16px',
        'gutter-xl': '24px',
        section: '32px',
        'page-margin': '24px',
      },
      transitionDuration: {
        'state-change': '100ms',
        'surface-enter': '200ms',
        'surface-exit': '150ms',
      },
      transitionTimingFunction: {
        'surface-enter': 'cubic-bezier(0.2, 0, 0, 1)',
        'surface-exit': 'cubic-bezier(0.3, 0, 1, 1)',
      },
      fontSize: {
        'display-lg': ['48px', { lineHeight: '52px', letterSpacing: '-0.5px', fontWeight: '800' }],
        'display-lg-mobile': ['32px', { lineHeight: '36px', letterSpacing: '-0.25px', fontWeight: '800' }],
        'display-md': ['36px', { lineHeight: '40px', letterSpacing: '-0.25px', fontWeight: '700' }],
        'display-md-mobile': ['28px', { lineHeight: '32px', letterSpacing: '-0.2px', fontWeight: '700' }],
        'metric-lg': ['24px', { lineHeight: '28px', letterSpacing: '-0.2px', fontWeight: '600' }],
        'metric-md': ['18px', { lineHeight: '22px', letterSpacing: '-0.1px', fontWeight: '600' }],
        'metric-sm': ['13px', { lineHeight: '18px', letterSpacing: '0px', fontWeight: '500' }],
        'headline-lg': ['26px', { lineHeight: '30px', letterSpacing: '-0.2px', fontWeight: '700' }],
        'headline-md': ['20px', { lineHeight: '24px', letterSpacing: '-0.1px', fontWeight: '700' }],
        'title-md': ['16px', { lineHeight: '22px', letterSpacing: '0px', fontWeight: '600' }],
        'body-md': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'body-sm': ['12px', { lineHeight: '16px', letterSpacing: '0.1px', fontWeight: '400' }],
        'label-lg': ['13px', { lineHeight: '18px', letterSpacing: '0.2px', fontWeight: '600' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.25px', fontWeight: '600' }],
        'label-sm': ['11px', { lineHeight: '14px', letterSpacing: '0.4px', fontWeight: '600' }],
      },
      colors: {
        // Cartographic Field Guide semantic tokens (adaptive Light / Dark)
        'topo-canvas': 'rgb(var(--ta-topo-canvas) / <alpha-value>)',
        sheet: 'rgb(var(--ta-sheet) / <alpha-value>)',
        'sheet-alt': 'rgb(var(--ta-sheet-alt) / <alpha-value>)',
        contour: 'rgb(var(--ta-contour) / <alpha-value>)',
        'grid-line': 'rgb(var(--ta-grid-line) / <alpha-value>)',
        ink: 'rgb(var(--ta-ink) / <alpha-value>)',
        'ink-muted': 'rgb(var(--ta-ink-muted) / <alpha-value>)',
        'trail-emerald': 'rgb(var(--ta-trail-emerald) / <alpha-value>)',
        'summit-orange': 'rgb(var(--ta-summit-orange) / <alpha-value>)',
        'danger-red': 'rgb(var(--ta-danger-red) / <alpha-value>)',

        // Mapped legacy-compatible adaptive tokens backed by Cartographic Field Guide vars
        background: 'rgb(var(--ta-topo-canvas) / <alpha-value>)',
        surface: {
          DEFAULT: 'rgb(var(--ta-topo-canvas) / <alpha-value>)',
          'container-lowest': 'rgb(var(--ta-sheet) / <alpha-value>)',
          'container-low': 'rgb(var(--ta-sheet-alt) / <alpha-value>)',
          container: 'rgb(var(--ta-surface-container) / <alpha-value>)',
          'container-high': 'rgb(var(--ta-grid-line) / <alpha-value>)',
          'container-highest': 'rgb(var(--ta-contour) / <alpha-value>)',
          variant: 'rgb(var(--ta-contour) / <alpha-value>)',
        },
        'on-surface': {
          DEFAULT: 'rgb(var(--ta-ink) / <alpha-value>)',
          variant: 'rgb(var(--ta-ink-muted) / <alpha-value>)',
        },
        'telemetry-ink': 'rgb(var(--ta-ink) / <alpha-value>)',
        outline: {
          DEFAULT: 'rgb(var(--ta-ink) / <alpha-value>)',
          variant: 'rgb(var(--ta-contour) / <alpha-value>)',
        },
        primary: {
          DEFAULT: 'rgb(var(--ta-trail-emerald) / <alpha-value>)',
          hover: 'rgb(var(--ta-primary-hover) / <alpha-value>)',
          on: 'rgb(var(--ta-on-primary) / <alpha-value>)',
        },
        secondary: {
          DEFAULT: 'rgb(var(--ta-ink-muted) / <alpha-value>)',
          container: 'rgb(var(--ta-secondary-container) / <alpha-value>)',
          'on-container': 'rgb(var(--ta-on-secondary-container) / <alpha-value>)',
        },
        tertiary: {
          DEFAULT: 'rgb(var(--ta-summit-orange) / <alpha-value>)',
        },
        inverse: {
          surface: 'rgb(var(--ta-inverse-surface) / <alpha-value>)',
          'on-surface': 'rgb(var(--ta-inverse-on-surface) / <alpha-value>)',
        },
        status: {
          safe: 'rgb(var(--ta-status-safe) / <alpha-value>)',
          'safe-bg': 'rgb(var(--ta-status-safe-bg) / <alpha-value>)',
          caution: 'rgb(var(--ta-status-caution) / <alpha-value>)',
          'caution-bg': 'rgb(var(--ta-status-caution-bg) / <alpha-value>)',
          warn: 'rgb(var(--ta-status-caution) / <alpha-value>)',
          danger: 'rgb(var(--ta-status-danger) / <alpha-value>)',
          'danger-bg': 'rgb(var(--ta-status-danger-bg) / <alpha-value>)',
        },
        brand: {
          emerald: '#15803D',
          pine: '#166534',
          mint: '#79DB8D',
          evergreen: '#052E16',
          amber: '#F97316',
          orange: '#F97316',
          crimson: '#DC2626',
          lockscreen: '#060E20',
        },
      },
    },
  },
  plugins: [],
};

export default config;
