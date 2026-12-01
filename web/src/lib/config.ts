// Settings that come from the build (web/.env, see web/.env.example).

/**
 * Where the outline files are served from. Defaults to /maps on this site.
 * Point it elsewhere (e.g. an R2 bucket or a GitHub release) to update map data without
 * an app deploy; that host must allow this site in its CORS settings, and the CSP
 * connect-src in public/_headers must list it.
 */
export const MAPS_BASE = (import.meta.env.VITE_MAPS_BASE_URL || "/maps").replace(/\/+$/, "");

/** Version of the map data in public/maps. Bump it when you replace the data (README). */
export const DATA_VERSION = "2026-12-01";
