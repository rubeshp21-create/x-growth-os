import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// X GROWTH OS — Vite configuration
// Using a relative base ('./') so the production build works identically on
// GitHub Pages (/x-growth-os/), locally, and inside a Capacitor Android WebView.
// SPA routing uses HashRouter (see src/App.tsx) so no server-side SPA fallback
// rewrite is required — critical for static-only hosting like GitHub Pages.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    target: "es2019",
    outDir: "dist",
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ["react", "react-dom", "react-router-dom"],
          motion: ["framer-motion"],
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: [".e2b.app", "4173-isi6o9yvvqnbv44dbzdvr.e2b.app"],
  },
  preview: {
    host: "0.0.0.0",
    port: 4173,
    allowedHosts: [".e2b.app", "4173-isi6o9yvvqnbv44dbzdvr.e2b.app"],
  },
});
