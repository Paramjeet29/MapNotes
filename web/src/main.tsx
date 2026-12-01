import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { App } from "./App";
import "./styles.css";

// Excalidraw's fonts are served from this site (copied by scripts/copy-assets.mjs),
// not from a CDN, so handwriting text works offline and the CSP can stay strict.
window.EXCALIDRAW_ASSET_PATH = "/";

// Offline support: the service worker updates itself in the background.
registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
