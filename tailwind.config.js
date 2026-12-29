/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        obsidian: "#05070d",
        midnight: "#080b14",
        panel: "#0b0f1c",
        panel2: "#0e1322",
        line: "#1b2438",
        cyanx: "#22d3ee",
        neon: "#38bdf8",
        violetx: "#8b5cf6",
        champagne: "#d4af7a",
        silver: "#9aa7bd",
      },
      fontFamily: {
        display: ["Orbitron", "Space Grotesk", "system-ui", "sans-serif"],
        sans: ["Inter", "Space Grotesk", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
      },
      boxShadow: {
        glow: "0 0 24px rgba(34,211,238,.18)",
        card: "0 10px 40px rgba(0,0,0,.45)",
      },
    },
  },
  plugins: [],
};
