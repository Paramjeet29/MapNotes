// Bindings and secrets the Worker gets from wrangler.jsonc, `wrangler secret put` and .dev.vars.
// (`npm run types` can generate a fuller version from wrangler.jsonc if you prefer.)
interface Env {
  ASSETS: Fetcher;
  HYPERDRIVE: Hyperdrive;
  API_LIMIT: RateLimit;
  LOGIN_LIMIT: RateLimit;
  SEARCH_LIMIT: RateLimit;

  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  /** Extra allowed origins, comma separated (the Vite dev server in local dev). */
  TRUSTED_ORIGINS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Online place search (geoapify.com). Without it, search finds only the built-in places. */
  GEOAPIFY_API_KEY?: string;
}
