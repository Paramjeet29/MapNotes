import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false, // registered in main.tsx (no inline script, so the CSP stays strict)
      includeAssets: ["favicon.svg", "icons/apple-touch-icon.png"],
      manifest: {
        name: "Map Notes",
        short_name: "Map Notes",
        description: "Write notes on exam-correct maps of India and the world.",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        scope: "/",
        background_color: "#f4f5f0",
        theme_color: "#f4f5f0",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // The app itself (Excalidraw's bundle is large).
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest}"],
        maximumFileSizeToCacheInBytes: 5_000_000,
        navigateFallback: "/index.html",
        // Never answer API calls (login, sync) with the app shell or a cached copy.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith("/places.json"),
            handler: "StaleWhileRevalidate",
            options: { cacheName: "places" },
          },
          {
            // Each outline is cached the first time it's opened, then works offline.
            urlPattern: ({ url }) => url.pathname.endsWith(".geojson"),
            handler: "CacheFirst",
            options: {
              cacheName: "outlines",
              expiration: { maxEntries: 2000 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ url }) => url.origin === self.location.origin && url.pathname.startsWith("/fonts/"),
            handler: "CacheFirst",
            options: { cacheName: "fonts", expiration: { maxEntries: 400 } },
          },
        ],
      },
    }),
  ],
  resolve: {
    // One React for the app, Excalidraw and Better Auth (two copies break hooks).
    dedupe: ["react", "react-dom"],
  },
  define: {
    // Excalidraw reads this at build time.
    "process.env.IS_PREACT": JSON.stringify("false"),
  },
  server: {
    // `npx wrangler dev` (repo root) runs the API on 8787; the Vite dev server forwards to it.
    proxy: { "/api": "http://localhost:8787" },
  },
});
