/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Figtree', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'] },
      colors: {
        // primary healthcare blue
        brand: { 50: '#EEF5FF', 100: '#DAE8FE', 200: '#B9D3FD', 300: '#8AB5F8', 400: '#5493EF', 500: '#2D74E2', 600: '#1D5BC4', 700: '#1A4A9F', 800: '#193E80', 900: '#163463' },
        // teal accent
        teal: { 50: '#EDFBF9', 100: '#D0F5F0', 200: '#A3EAE1', 300: '#6DD9CD', 400: '#3BC1B5', 500: '#1FA89E', 600: '#168781', 700: '#146C68', 800: '#145655', 900: '#134746' },
        // text / neutrals with a slight blue-green cast
        ink: { 50: '#F4F8FA', 100: '#E8EFF4', 200: '#D3DEE7', 300: '#B3C3D1', 400: '#8497AA', 500: '#5B6F84', 600: '#41566C', 700: '#2C4157', 800: '#1B2F43', 900: '#0F2233', 950: '#08202F' },
      },
      boxShadow: { card: '0 1px 2px rgba(15,34,51,.05), 0 1px 3px rgba(15,34,51,.04)', pop: '0 12px 32px -8px rgba(15,34,51,.22)' },
    },
  },
  plugins: [],
};
