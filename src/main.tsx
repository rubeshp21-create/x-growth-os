import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { serviceWorkerRegistration } from "./lib/serviceWorker";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// PWA service worker (offline shell). Registered only in production builds
// served over HTTPS or localhost; failures are silent by design.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    const registration = serviceWorkerRegistration(import.meta.env.BASE_URL, document.baseURI);
    navigator.serviceWorker.register(registration.scriptUrl, { scope: registration.scope }).catch(() => undefined);
  });
}
