import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// X GROWTH OS — Vite configuration
// Using a relative base ('./') so the production build works identically on
// GitHub Pages (/x-growth-os/), locally, and inside a Capacitor Android WebView.
// Navigation is in-page view state (src/App.tsx) — no router dependency, so
// no server-side SPA fallback rewrite is required on static hosting.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    target: "es2019",
    outDir: "dist",
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // Vite 8 types manualChunks as a function — same chunk split as before.
        manualChunks: (id: string) => {
          if (id.includes("node_modules/scheduler") || id.includes("node_modules/react-dom") || id.includes("node_modules/react/")) return "vendor";
          if (id.includes("node_modules/framer-motion")) return "motion";
          return undefined;
        },
      },
    },
  },
  // Dev/preview servers bind loopback by default (secure on any network).
  // Set XGROWTH_DEV_HOST=0.0.0.0 only on a trusted network / sandbox preview.
  server: {
    host: process.env.XGROWTH_DEV_HOST || "127.0.0.1",
    port: 5173,
    allowedHosts: [".e2b.app"],
  },
  preview: {
    host: process.env.XGROWTH_DEV_HOST || "127.0.0.1",
    port: 4173,
    allowedHosts: [".e2b.app"],
  },
});
