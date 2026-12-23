import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg0: 'var(--cf-bg-0)',
        bg1: 'var(--cf-bg-1)',
        bg2: 'var(--cf-bg-2)',
        bg3: 'var(--cf-bg-3)',
        line: 'var(--cf-line)',
        line2: 'var(--cf-line-2)',
        t0: 'var(--cf-text-0)',
        t1: 'var(--cf-text-1)',
        t2: 'var(--cf-text-2)',
        accent: 'var(--cf-accent)',
        accent2: 'var(--cf-accent-2)',
        pos: 'var(--cf-pos)',
        neg: 'var(--cf-neg)',
        warn: 'var(--cf-warn)',
      },
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'Liberation Mono', 'monospace'],
      },
      fontSize: {
        '2xs': ['10px', { lineHeight: '14px' }],
        xs: ['11px', { lineHeight: '15px' }],
      },
      borderRadius: { DEFAULT: '2px', sm: '2px', md: '3px', lg: '4px' },
    },
  },
  plugins: [],
};
export default config;