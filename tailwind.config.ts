import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{svelte,ts,js}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Barlow Condensed"', 'sans-serif'],
        body: ['"IBM Plex Sans"', 'sans-serif'],
        label: ['"IBM Plex Sans"', 'sans-serif'],
        sans: ['"IBM Plex Sans"', 'sans-serif'],
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '8px',
        md: '12px',
        lg: '16px',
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
        'display-lg': ['48px', { lineHeight: '52px', letterSpacing: '-0.5px', fontWeight: '700' }],
        'display-lg-mobile': ['32px', { lineHeight: '36px', letterSpacing: '-0.25px', fontWeight: '700' }],
        'display-md': ['36px', { lineHeight: '40px', letterSpacing: '-0.25px', fontWeight: '700' }],
        'display-md-mobile': ['28px', { lineHeight: '32px', letterSpacing: '-0.2px', fontWeight: '700' }],
        'metric-lg': ['28px', { lineHeight: '32px', letterSpacing: '0px', fontWeight: '600' }],
        'metric-md': ['20px', { lineHeight: '24px', letterSpacing: '0px', fontWeight: '600' }],
        'metric-sm': ['16px', { lineHeight: '20px', letterSpacing: '0.25px', fontWeight: '600' }],
        'headline-lg': ['24px', { lineHeight: '30px', letterSpacing: '-0.2px', fontWeight: '600' }],
        'headline-md': ['20px', { lineHeight: '26px', letterSpacing: '-0.1px', fontWeight: '600' }],
        'title-md': ['16px', { lineHeight: '22px', letterSpacing: '0px', fontWeight: '600' }],
        'body-md': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'body-sm': ['12px', { lineHeight: '16px', letterSpacing: '0.1px', fontWeight: '400' }],
        'label-lg': ['14px', { lineHeight: '20px', letterSpacing: '0.1px', fontWeight: '500' }],
        'label-md': ['12px', { lineHeight: '16px', letterSpacing: '0.25px', fontWeight: '500' }],
        'label-sm': ['11px', { lineHeight: '14px', letterSpacing: '0.4px', fontWeight: '600' }],
      },
      colors: {
        // Adaptive semantic tokens backed by CSS custom properties (:root / .dark)
        background: 'rgb(var(--ta-background) / <alpha-value>)',
        surface: {
          DEFAULT: 'rgb(var(--ta-surface) / <alpha-value>)',
          'container-lowest': 'rgb(var(--ta-surface-container-lowest) / <alpha-value>)',
          'container-low': 'rgb(var(--ta-surface-container-low) / <alpha-value>)',
          container: 'rgb(var(--ta-surface-container) / <alpha-value>)',
          'container-high': 'rgb(var(--ta-surface-container-high) / <alpha-value>)',
          'container-highest': 'rgb(var(--ta-surface-container-highest) / <alpha-value>)',
          variant: 'rgb(var(--ta-surface-variant) / <alpha-value>)',
        },
        'on-surface': {
          DEFAULT: 'rgb(var(--ta-on-surface) / <alpha-value>)',
          variant: 'rgb(var(--ta-on-surface-variant) / <alpha-value>)',
        },
        'telemetry-ink': 'rgb(var(--ta-telemetry-ink) / <alpha-value>)',
        outline: {
          DEFAULT: 'rgb(var(--ta-outline) / <alpha-value>)',
          variant: 'rgb(var(--ta-outline-variant) / <alpha-value>)',
        },
        primary: {
          DEFAULT: 'rgb(var(--ta-primary) / <alpha-value>)',
          hover: 'rgb(var(--ta-primary-hover) / <alpha-value>)',
          on: 'rgb(var(--ta-on-primary) / <alpha-value>)',
        },
        secondary: {
          DEFAULT: 'rgb(var(--ta-secondary) / <alpha-value>)',
          container: 'rgb(var(--ta-secondary-container) / <alpha-value>)',
          'on-container': 'rgb(var(--ta-on-secondary-container) / <alpha-value>)',
        },
        tertiary: {
          DEFAULT: 'rgb(var(--ta-tertiary) / <alpha-value>)',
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
          danger: 'rgb(var(--ta-status-danger) / <alpha-value>)',
          'danger-bg': 'rgb(var(--ta-status-danger-bg) / <alpha-value>)',
        },
        // Explicit static palette anchors (useful for permanently-dark Lock-Screen card & charts)
        brand: {
          emerald: '#15803D',
          pine: '#00652C',
          mint: '#79DB8D',
          evergreen: '#003916',
          amber: '#D97706',
          crimson: '#BF0715',
          berry: '#97344A',
          lockscreen: '#060E20',
        },
      },
    },
  },
  plugins: [],
};

export default config;
