/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  /** Optional: where outline files are served from (default /maps). See web/.env.example. */
  readonly VITE_MAPS_BASE_URL?: string;
}

interface Window {
  EXCALIDRAW_ASSET_PATH?: string | string[];
}
