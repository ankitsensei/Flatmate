/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/app/**/*.{js,jsx,ts,tsx}",
    "./src/components/**/*.{js,jsx,ts,tsx}",
    "./src/hooks/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        // Brand — emerald
        primary: {
          50: "#ecfdf5",
          100: "#d1fae5",
          200: "#a7f3d0",
          300: "#6ee7b7",
          400: "#34d399",
          500: "#10b981",
          600: "#059669",
          700: "#047857",
          800: "#065f46",
          900: "#064e3b",
          950: "#022c22",
        },
        // Semantic status colors
        success: {
          DEFAULT: "#16a34a",
          soft: "#dcfce7",
        },
        warning: {
          DEFAULT: "#d97706",
          soft: "#fef3c7",
        },
        danger: {
          DEFAULT: "#dc2626",
          soft: "#fee2e2",
        },
        // Light theme surfaces (warm white / light neutral)
        surface: {
          DEFAULT: "#faf9f7",
          raised: "#ffffff",
          sunken: "#f1efec",
          border: "#e7e3de",
          muted: "#8a8378",
        },
        // Dark theme surfaces (deep charcoal)
        dsurface: {
          DEFAULT: "#131414",
          raised: "#1c1e1e",
          sunken: "#0d0e0e",
          border: "#2a2d2d",
          muted: "#9aa09d",
        },
      },
      borderRadius: {
        card: "20px",
        pill: "999px",
      },
      fontSize: {
        "2xs": "11px",
      },
      boxShadow: {
        card: "0 1px 2px rgba(16, 24, 40, 0.05), 0 8px 24px -12px rgba(16, 24, 40, 0.12)",
        "card-dark":
          "0 1px 2px rgba(0, 0, 0, 0.4), 0 8px 24px -12px rgba(0, 0, 0, 0.6)",
        soft: "0 1px 3px rgba(16, 24, 40, 0.08)",
      },
    },
  },
  plugins: [],
};
