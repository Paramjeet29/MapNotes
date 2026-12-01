import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { App } from "./App";
import "./styles.css";

// Excalidraw's fonts are served from this site (copied by scripts/copy-assets.mjs),
// not from a CDN, so handwriting text works offline and the CSP can stay strict.
window.EXCALIDRAW_ASSET_PATH = "/";

// In iPad portrait, sheets sit at the bottom of the screen. Safari's keyboard covers the page
// without resizing it, so the keyboard's height goes into --kb and the sheet rises above it.
const vv = window.visualViewport;
if (vv) {
  const onViewport = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty("--kb", `${Math.round(kb)}px`);
  };
  vv.addEventListener("resize", onViewport);
  vv.addEventListener("scroll", onViewport);
}

// Offline support: the service worker updates itself in the background.
registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
