import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // White & neutral base, terracotta + forest green as the only accents
        background: '#ffffff',
        foreground: '#1c1917',
        accent: {
          DEFAULT: '#a84a0f',
          light: '#e09f77',
        },
        'auro-green': '#3d5c38',
        sand: '#e3e1dd',
        terra: {
          50: '#fbf3ee', 100: '#f6e3d6', 200: '#edc5ab', 300: '#e09f77', 400: '#cf7444',
          500: '#bc5a24', 600: '#a84a0f', 700: '#8a3d0d', 800: '#6e310d', 900: '#57280d',
        },
        forest: {
          50: '#f1f5f0', 100: '#dde8db', 200: '#bcd1b8', 300: '#93b38d', 400: '#6a9064',
          500: '#4d7447', 600: '#3d5c38', 700: '#324b2e', 800: '#293d26', 900: '#213120',
        },
      },
      fontFamily: {
        sans: ['var(--font-geist-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-geist-mono)', 'monospace'],
      },
    },
  },
  plugins: [],
}

export default config
