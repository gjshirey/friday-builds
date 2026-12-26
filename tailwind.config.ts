import type { Config } from 'tailwindcss';

export default {
  content: ['./src/renderer/index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#0b0d11',
          900: '#101319',
          850: '#151921',
          800: '#1b202b',
          700: '#252c3b',
          600: '#343e52',
        },
        ember: {
          400: '#f5b041',
          500: '#e8913a',
          600: '#cf7422',
        },
        steel: {
          300: '#c7d2e0',
          400: '#94a3b8',
          500: '#64748b',
        },
        mint: {
          400: '#4ade80',
          500: '#22c55e',
        },
        crimson: {
          400: '#f87171',
          500: '#ef4444',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI Variable Text"', '"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Segoe UI Variable Display"', '"Space Grotesk"', '"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"Cascadia Code"', '"JetBrains Mono"', 'Consolas', 'monospace'],
      },
      boxShadow: {
        panel: '0 10px 30px -12px rgba(0, 0, 0, 0.65)',
        card: '0 8px 24px -10px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
} satisfies Config;
