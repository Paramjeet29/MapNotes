import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AuthLike } from "../worker/auth";
import type { Db } from "../worker/db";
import { createApp, MAX_PAGE_BYTES } from "../worker/app";
import { PULL_LIMIT } from "../worker/pages";

// Real routes and SQL on an in-memory Postgres. Only the session is faked:
// the "x-test-user" header stands in for a signed-in cookie.
let pg: PGlite;
const db: Db = {
  query: (text, params) => pg.query(text, params as unknown[]) as never,
  end: async () => {},
};
const auth: AuthLike = {
  handler: async () => new Response("auth"),
  api: {
    getSession: async ({ headers }) => {
      const id = headers.get("x-test-user");
      return id ? { user: { id } } : null;
    },
  },
};
let limitOk = true;
const env = {
  API_LIMIT: { limit: async () => ({ success: limitOk }) },
  LOGIN_LIMIT: { limit: async () => ({ success: limitOk }) },
} as unknown as Env;
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
const app = createApp({ getPool: () => db, getAuth: () => auth });

function call(path: string, init: RequestInit & { user?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.user) headers.set("x-test-user", init.user);
  if (init.body) headers.set("content-type", "application/json");
  return app.request(path, { ...init, headers }, env, ctx);
}

function page(over: Record<string, unknown> = {}) {
  return {
    name: "Rajasthan",
    type: "state",
    dataVersion: "2026-12-01",
    scene: { type: "excalidraw", version: 2, elements: [{ id: "a" }], appState: {}, files: {} },
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...over,
  };
}

const put = (user: string, id: string, body: unknown) =>
  call(`/api/pages/${id}`, { method: "PUT", user, body: JSON.stringify(body) });

async function pullAll(user: string) {
  const out: any[] = [];
  let since = 0;
  let after = "";
  for (;;) {
    const res = await call(`/api/pages?since=${since}&after=${after}`, { user });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { pages: any[]; more: boolean };
    out.push(...body.pages);
    if (!body.more) return out;
    ({ since, after } = body.pages.at(-1)!.cursor);
  }
}

beforeAll(async () => {
  pg = new PGlite();
  for (const f of ["0001_auth.sql", "0002_pages.sql"]) {
    await pg.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), "utf8"));
  }
});

beforeEach(async () => {
  limitOk = true;
  await pg.exec(`delete from pages; delete from "user";`);
  for (const id of ["alice", "bob"]) {
    await pg.query(`insert into "user" (id, name, email) values ($1, $1, $1 || '@example.com')`, [id]);
  }
});

describe("/api/pages", () => {
  it("needs a signed-in user", async () => {
    expect((await call("/api/pages")).status).toBe(401);
    expect((await call("/api/pages/in-rajasthan", { method: "PUT", body: "{}" })).status).toBe(401);
  });

  it("saves a page and gives it back", async () => {
    expect((await put("alice", "in-rajasthan", page())).status).toBe(200);
    const [p] = await pullAll("alice");
    expect(p).toMatchObject({
      placeId: "in-rajasthan",
      name: "Rajasthan",
      type: "state",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      deleted: false,
    });
    expect(p.scene.elements).toEqual([{ id: "a" }]);
  });

  it("never shows one user's pages to another", async () => {
    await put("alice", "in-rajasthan", page());
    expect(await pullAll("bob")).toEqual([]);

    // Bob writing the same place makes his own row; Alice's stays as it was.
    await put("bob", "in-rajasthan", page({ name: "Bob's", updatedAt: 1_800_000_000_000 }));
    const [a] = await pullAll("alice");
    expect(a.name).toBe("Rajasthan");

    // And Bob can't delete Alice's copy.
    await call("/api/pages/in-rajasthan", { method: "DELETE", user: "bob" });
    expect((await pullAll("alice"))[0].deleted).toBe(false);
  });

  it("keeps the newest copy and answers 409 to an older one", async () => {
    await put("alice", "in-rajasthan", page({ updatedAt: 1_700_000_000_500, name: "Newer" }));
    const res = await put("alice", "in-rajasthan", page({ updatedAt: 1_700_000_000_100, name: "Older" }));
    expect(res.status).toBe(409);
    expect((await pullAll("alice"))[0].name).toBe("Newer");
  });

  it("refuses malformed bodies and ids", async () => {
    expect((await put("alice", "in-rajasthan", { nope: true })).status).toBe(400);
    expect((await put("alice", "BAD_ID", page())).status).toBe(400);
    expect((await put("alice", "x", page({ type: "planet" }))).status).toBe(400);
    expect((await put("alice", "x", page({ scene: { type: "other", elements: [] } }))).status).toBe(400);
    expect((await put("alice", "x", page({ thumb: "javascript:alert(1)" }))).status).toBe(400);
    expect(
      (await call("/api/pages/x", { method: "PUT", user: "alice", body: "not json" })).status,
    ).toBe(400);
  });

  it("refuses a clock far in the future", async () => {
    expect((await put("alice", "x", page({ updatedAt: Date.now() + 60 * 60_000 }))).status).toBe(400);
  });

  it("refuses a page over the size limit with 413", async () => {
    const big = page({ scene: { type: "excalidraw", elements: [{ text: "x".repeat(MAX_PAGE_BYTES) }] } });
    expect((await put("alice", "x", big)).status).toBe(413);
  });

  it("soft-deletes, dropping the notes", async () => {
    await put("alice", "in-rajasthan", page({ thumb: "data:image/jpeg;base64,AAAA" }));
    await call("/api/pages/in-rajasthan", { method: "DELETE", user: "alice" });
    const [p] = await pullAll("alice");
    expect(p.deleted).toBe(true);
    expect(p.scene.elements).toEqual([]);
    expect(p.thumb).toBeUndefined();
  });

  it("a delete sent as a newer PUT also drops the notes", async () => {
    await put("alice", "x", page());
    await put("alice", "x", page({ deleted: true, updatedAt: 1_700_000_000_001 }));
    const [p] = await pullAll("alice");
    expect(p.deleted).toBe(true);
    expect(p.scene.elements).toEqual([]);
  });

  it("pulls in pages and only returns what changed since the cursor", async () => {
    const ids = Array.from({ length: PULL_LIMIT + 3 }, (_, i) => `p-${i}`);
    for (const id of ids) await put("alice", id, page());
    const all = await pullAll("alice");
    expect(all.map((p) => p.placeId).sort()).toEqual([...ids].sort());

    const { since, after } = all.at(-1)!.cursor;
    let res = await call(`/api/pages?since=${since}&after=${after}`, { user: "alice" });
    expect(((await res.json()) as any).pages).toEqual([]);

    await put("alice", "p-0", page({ updatedAt: 1_700_000_000_999 }));
    res = await call(`/api/pages?since=${since}&after=${after}`, { user: "alice" });
    expect(((await res.json()) as any).pages.map((p: any) => p.placeId)).toEqual(["p-0"]);
  });

  it("refuses a bad cursor", async () => {
    expect((await call("/api/pages?since=-1", { user: "alice" })).status).toBe(400);
    expect((await call("/api/pages?since=0&after=DROP%20TABLE", { user: "alice" })).status).toBe(400);
  });

  it("answers 429 when the per-user limit is hit", async () => {
    limitOk = false;
    expect((await call("/api/pages", { user: "alice" })).status).toBe(429);
  });

  it("marks API answers as not cacheable", async () => {
    const res = await call("/api/pages", { user: "alice" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("/api/auth", () => {
  it("limits sign-in attempts per address", async () => {
    limitOk = false;
    const res = await call("/api/auth/sign-in/email", { method: "POST", body: "{}" });
    expect(res.status).toBe(429);
  });

  it("hands everything else to Better Auth", async () => {
    const res = await call("/api/auth/get-session");
    expect(await res.text()).toBe("auth");
  });

  it("answers unknown API paths with 404", async () => {
    expect((await call("/api/nope")).status).toBe(404);
  });
});
