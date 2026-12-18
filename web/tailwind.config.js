/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#f2f5f5', 100: '#dfe7e7', 200: '#c0cfd0', 300: '#9fb2b3', 400: '#809495', 500: '#667a7b', 600: '#516263', 700: '#424f50', 800: '#2c3637', 900: '#1b2324', 950: '#121819' },
        gold: { 300: '#efd27a', 400: '#e3bb4a', 500: '#d4a537', 600: '#b5872a' },
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'Roboto', '"Helvetica Neue"', 'Arial', 'system-ui', 'sans-serif'],
      },
      boxShadow: { panel: '0 10px 40px -10px rgba(0,0,0,.35)' },
    },
  },
  plugins: [],
};
