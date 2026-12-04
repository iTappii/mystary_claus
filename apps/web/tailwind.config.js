/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        winter: {
          950: '#071019',
          900: '#0B1622',
          800: '#102030',
          700: '#183047',
        },
        festive: {
          gold: '#F5C451',
          red: '#E63946',
          pine: '#2A9D8F',
          frost: '#E8F1F8',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
