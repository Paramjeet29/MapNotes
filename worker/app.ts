import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import type { AuthLike } from "./auth";
import type { Db } from "./db";
import { pages, type AppEnv } from "./pages";
import { placesRoutes } from "./places";

export type Deps = {
  getPool(env: Env): Db;
  getAuth(env: Env, pool: Db): AuthLike;
  /** For calls to the place-search service; tests pass a fake. */
  fetch?: typeof fetch;
};

/** Max size of one saved page (outline + notes + pasted images). */
export const MAX_PAGE_BYTES = 3 * 1024 * 1024;

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>();

  app.use("/api/*", secureHeaders());
  // Notes are private: no shared cache (browser, Cloudflare, service worker) keeps a copy.
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  // One database pool per request, closed after the response is sent.
  app.use("/api/*", async (c, next) => {
    const pool = deps.getPool(c.env);
    c.set("pool", pool);
    try {
      await next();
    } finally {
      c.executionCtx.waitUntil(pool.end().catch(() => {}));
    }
  });

  // Sign in, sign up, sign out, Google callback, session: all Better Auth.
  // Sign-in and sign-up get an extra per-address limit against password guessing.
  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    if (c.req.method === "POST" && /\/(sign-in|sign-up)/.test(c.req.path)) {
      const ip = c.req.header("cf-connecting-ip") ?? "unknown";
      const { success } = await c.env.LOGIN_LIMIT.limit({ key: ip });
      if (!success) return c.json({ error: "too many attempts" }, 429);
    }
    return deps.getAuth(c.env, c.get("pool")).handler(c.req.raw);
  });

  // Notes need a signed-in user. The user id is taken from the session here, and
  // only here, then every query filters by it.
  app.use("/api/pages/*", async (c, next) => {
    const session = await deps
      .getAuth(c.env, c.get("pool"))
      .api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "unauthorized" }, 401);
    c.set("userId", session.user.id);
    const { success } = await c.env.API_LIMIT.limit({ key: session.user.id });
    if (!success) return c.json({ error: "slow down" }, 429);
    await next();
  });
  app.use(
    "/api/pages/*",
    bodyLimit({ maxSize: MAX_PAGE_BYTES, onError: (c) => c.json({ error: "too large" }, 413) }),
  );
  app.route("/api/pages", pages);

  // Online place search: no sign-in needed (guests plan too), limited per address.
  app.route("/api/places", placesRoutes(deps.fetch ?? ((...a) => fetch(...a))));

  app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

  // Only /api/* runs the Worker first; anything else that lands here is a static file.
  app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

  // Log the error type on the server, never the note content; the client gets no details.
  app.onError((err, c) => {
    console.error("api error:", err.name, err.message.slice(0, 200));
    return c.json({ error: "server" }, 500);
  });

  return app;
}
