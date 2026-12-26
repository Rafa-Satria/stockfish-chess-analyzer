/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        app: "#1c1b19",
        panel: "#262421",
        panel2: "#302e2b",
        line: "#3a3834",
        lineSoft: "#322f2c",
        ink: "#f0ebe6",
        muted: "#b5afa7",
        dim: "#9b958c",
        brand: {
          DEFAULT: "#81b64c",
          hover: "#95bb4a",
          ink: "#141b0b",
        },
      },
      borderRadius: {
        panel: "8px",
      },
    },
  },
  plugins: [],
};
