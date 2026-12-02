/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  // The product is a dark-first, near-black dashboard. The root layout also
  // pins NativeWind's color scheme to `dark`, so `dark:` classes stay in step
  // with the base tokens on every device.
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        // ── Midnight Categorical Dashboard ───────────────────────────────
        background: '#0F0F11',
        surface: {
          DEFAULT: '#1A1A1C',
          alt: '#27272A',
          raised: '#1A1A1C',
          sunken: '#27272A',
          border: '#3F3F46',
          muted: '#A1A1AA',
        },
        // Mirrors of the surface tokens for any remaining `dark:` classes.
        dsurface: {
          DEFAULT: '#0F0F11',
          alt: '#27272A',
          raised: '#1A1A1C',
          sunken: '#27272A',
          border: '#3F3F46',
          muted: '#A1A1AA',
        },
        border: '#3F3F46',
        'on-surface': '#FAFAFA',
        'on-surface-variant': '#A1A1AA',
        foreground: '#FAFAFA',

        // Coral — the primary action / active colour.
        primary: {
          DEFAULT: '#F7A5A5',
          50: '#2A1E20',
          100: '#3A282B',
          200: '#5C3A3E',
          300: '#F9C4C4',
          400: '#F9B5B5',
          500: '#F7A5A5',
          600: '#F7A5A5',
          700: '#F2B8B8',
          800: '#F7C6C6',
          900: '#5C3A3E',
          950: '#2A1E20',
        },
        // Periwinkle — selected chips, secondary category.
        secondary: {
          DEFAULT: '#8E99F3',
          50: '#1E2030',
          100: '#282B40',
          200: '#3C4066',
          300: '#B9BFF8',
          400: '#A4ADF5',
          500: '#8E99F3',
          600: '#8E99F3',
          700: '#A4ADF5',
          800: '#B9BFF8',
          900: '#3C4066',
          950: '#1E2030',
        },
        // Butter yellow — accent / focal highlight.
        accent: {
          DEFAULT: '#FCE570',
          50: '#2E2A18',
          100: '#3A3520',
          200: '#5C5330',
          300: '#FCE570',
          400: '#FCE570',
          500: '#FCE570',
          600: '#FCE570',
          700: '#FCE570',
          800: '#FEF0A8',
          900: '#5C5330',
          950: '#2E2A18',
        },
        success: {
          DEFAULT: '#4ADE80',
          soft: '#1C3327',
        },
        warning: {
          DEFAULT: '#FCE570',
          soft: '#3A3520',
        },
        danger: {
          DEFAULT: '#EF4444',
          soft: '#3A1F22',
        },
        error: '#EF4444',
        violet: '#C084FC',
        coral: '#FF8577',
        // Neutral scale tuned for the dark canvas. Existing screens that pair
        // `text-neutral-900` with `dark:text-neutral-50` keep working because
        // dark mode is pinned on.
        neutral: {
          50: '#FAFAFA',
          100: '#F4F4F5',
          200: '#E4E4E7',
          300: '#D4D4D8',
          400: '#A1A1AA',
          500: '#71717A',
          600: '#52525B',
          700: '#3F3F46',
          800: '#27272A',
          900: '#18181B',
          950: '#0F0F11',
        },
      },
      fontFamily: {
        // Space Grotesk ships 300–700; the design's "900" look is achieved
        // with the 700 face plus tight tracking.
        heading: ['SpaceGrotesk_700Bold'],
        display: ['SpaceGrotesk_700Bold'],
        sans: ['PlusJakartaSans_500Medium'],
        label: ['PlusJakartaSans_700Bold'],
        mono: ['JetBrainsMono_500Medium'],
      },
      fontSize: {
        '2xs': ['10px', { lineHeight: '12px' }],
        '3xs': ['9px', { lineHeight: '11px' }],
        'display-lg': ['30px', { lineHeight: '30px', letterSpacing: '-0.75px' }],
        'display-md': ['24px', { lineHeight: '26px', letterSpacing: '-0.48px' }],
        'numeral-xl': ['36px', { lineHeight: '36px', letterSpacing: '-0.72px' }],
        'numeral-lg': ['24px', { lineHeight: '24px', letterSpacing: '-0.24px' }],
        'headline-md': ['20px', { lineHeight: '24px', letterSpacing: '-0.2px' }],
        'label-uppercase': ['12px', { lineHeight: '12px', letterSpacing: '1.44px' }],
        'label-micro': ['10px', { lineHeight: '10px', letterSpacing: '1px' }],
      },
      borderRadius: {
        sm: '4px',
        md: '12px',
        lg: '16px',
        xl: '24px',
        card: '24px',
        pill: '9999px',
      },
      boxShadow: {
        // Flat system: surfaces are separated by hairlines, not shadows.
        // Coloured auras are a plain React Native style (`src/components/ui/aura.ts`),
        // never a NativeWind `shadow-*` utility: the utility upgrade path can
        // remount a subtree outside the router context and crash the app.
        card: 'none',
        'card-dark': 'none',
        soft: 'none',
      },
    },
  },
  plugins: [],
};
