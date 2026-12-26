module.exports = {
  content: ['./src/**/*.{html,ts}'],
  corePlugins: {
    preflight: false,
  },
  important: true,
  theme: {
    screens: {
      sm: '576px',
      md: '768px',
      lg: '1024px',
    },

    colors: {
      primary: {
        100: 'var(--primary-100)',
        200: 'var(--primary-200)',
        300: 'var(--primary-300)',
        400: 'var(--primary-400)',
        500: 'var(--primary-500)',
        600: 'var(--primary-600)',
        700: 'var(--primary-700)',
        800: 'var(--primary-800)',
        900: 'var(--primary-900)',
        DEFAULT: 'var(--primary-600)',
      },
      basic: {
        100: 'var(--basic-100)',
        200: 'var(--basic-200)',
        300: 'var(--basic-300)',
        400: 'var(--basic-400)',
        500: 'var(--basic-500)',
        600: 'var(--basic-600)',
        700: 'var(--basic-700)',
        800: 'var(--basic-800)',
        900: 'var(--basic-900)',
        1000: 'var(--basic-1000)',
        1100: 'var(--basic-1100)',
        DEFAULT: 'var(--basic-100)',
      },
      accent: {
        300: 'var(--accent-300)',
        400: 'var(--accent-400)',
        500: 'var(--accent-500)',
        DEFAULT: 'var(--accent-500)',
      },
      success: {
        400: 'var(--success-400)',
        500: 'var(--success-500)',
        DEFAULT: 'var(--success-500)',
      },
      error: {
        400: 'var(--error-400)',
        500: 'var(--error-500)',
        DEFAULT: 'var(--error-500)',
      },
      warning: {
        400: 'var(--warning-400)',
        500: 'var(--warning-500)',
        DEFAULT: 'var(--warning-500)',
      },
    },
    extend: {
      fontSize: {
        lg: ['var(--lg-fontSize)', { lineHeight: 'var(--lg-lineHeight)' }],
        sm: ['var(--sm-fontSize)', { lineHeight: 'var(--sm-lineHeight)' }],
      },
    },
  },
  plugins: [],
};
