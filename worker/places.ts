// Online place search, for everything the built-in map files don't have: cities, towns,
// lakes, parks, monuments, other countries' provinces. Geoapify (OpenStreetMap data) answers.
//
//   GET /api/places/search?q=amsterdam   → Geoapify's suggestions, as they come
//   GET /api/places/outline/<id>         → Geoapify's details for one place, with its outline
//
// This only checks the request, adds the key (which stays here on the server) and caches the
// answer. It doesn't read the answer: the app filters the results, simplifies the outline and
// fits it to India's official boundary itself (web/src/lib/online.ts), so these calls use
// almost no Worker CPU even for a big region's outline.
//
// Open to everyone (guests search too), limited per address, and cached by Cloudflare so the
// same search doesn't spend the free allowance twice.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "./pages";

const GEOAPIFY = "https://api.geoapify.com";
const SEARCH_TTL = 7 * 24 * 3600; // places don't move
const OUTLINE_TTL = 30 * 24 * 3600;
/** Part of every cache key: change it when the shape of what's cached changes. */
const CACHE_VERSION = "v2";

const query = z.string().trim().min(2).max(100);
// Geoapify's place ids are long letter-and-digit strings.
const placeRef = z.string().regex(/^[A-Za-z0-9]{8,400}$/);

type Fetch = typeof fetch;

/** Passes Geoapify's answer through untouched (no parsing), or a short error. */
async function forward(fetchFn: Fetch, url: URL) {
  const res = await fetchFn(url);
  if (!res.ok) {
    return Response.json(
      { error: res.status === 404 ? "not-found" : "upstream" },
      { status: res.status === 404 ? 404 : 502 },
    );
  }
  return new Response(res.body, { headers: { "content-type": "application/json" } });
}

async function cached(
  c: { executionCtx: { waitUntil(p: Promise<unknown>): void } },
  key: string,
  ttl: number,
  make: () => Promise<Response>,
) {
  // The Cache API isn't there in tests, and does nothing in some previews; then this just runs.
  const cache = typeof caches !== "undefined" ? (caches as unknown as { default: Cache }).default : null;
  const req = new Request(`https://mapnotes.cache/${CACHE_VERSION}/${key}`);
  const hit = await cache?.match(req);
  if (hit) return new Response(hit.body, { headers: { "content-type": "application/json" } });
  const res = await make();
  if (cache && res.ok && res.body) {
    // One copy to the cache, one to the app, still without reading it.
    const [toCache, toSend] = res.body.tee();
    const copy = new Response(toCache, {
      headers: { "content-type": "application/json", "cache-control": `public, max-age=${ttl}` },
    });
    c.executionCtx.waitUntil(cache.put(req, copy));
    return new Response(toSend, { headers: { "content-type": "application/json" } });
  }
  return res;
}

export function placesRoutes(fetchFn: Fetch) {
  const places = new Hono<AppEnv>();

  places.use("*", async (c, next) => {
    if (!c.env.GEOAPIFY_API_KEY) return c.json({ error: "not-set-up" }, 503);
    const ip = c.req.header("cf-connecting-ip") ?? "unknown";
    const { success } = await c.env.SEARCH_LIMIT.limit({ key: ip });
    if (!success) return c.json({ error: "slow down" }, 429);
    await next();
  });

  places.get("/search", async (c) => {
    const q = query.safeParse(c.req.query("q") ?? "");
    if (!q.success) return c.json({ error: "invalid" }, 400);
    const text = q.data.toLowerCase();
    return cached(c, `search/${encodeURIComponent(text)}`, SEARCH_TTL, () => {
      const url = new URL(`${GEOAPIFY}/v1/geocode/autocomplete`);
      url.search = new URLSearchParams({
        text,
        format: "json",
        limit: "10",
        lang: "en",
        apiKey: c.env.GEOAPIFY_API_KEY!,
      }).toString();
      return forward(fetchFn, url);
    });
  });

  places.get("/outline/:id", async (c) => {
    const id = placeRef.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "invalid" }, 400);
    return cached(c, `outline/${id.data}`, OUTLINE_TTL, () => {
      const url = new URL(`${GEOAPIFY}/v2/place-details`);
      url.search = new URLSearchParams({
        id: id.data,
        features: "details",
        lang: "en",
        apiKey: c.env.GEOAPIFY_API_KEY!,
      }).toString();
      return forward(fetchFn, url);
    });
  });

  return places;
}
