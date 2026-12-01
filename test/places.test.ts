import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../worker/app";
import type { AuthLike } from "../worker/auth";

// The Worker only checks requests, adds the key and passes Geoapify's answer through;
// the app does the rest (web/src/lib/online.test.ts). Geoapify is faked here.
let answers: Record<string, unknown> = {};
let calls: URL[] = [];
let limitOk = true;
const fakeFetch = (async (input: RequestInfo | URL) => {
  const url = new URL(String(input));
  calls.push(url);
  const body = url.pathname.includes("autocomplete") ? answers.search : answers[url.searchParams.get("id")!];
  if (body === "fail") return new Response("busy", { status: 500 });
  return body ? Response.json(body) : new Response("no", { status: 404 });
}) as typeof fetch;

const auth: AuthLike = { handler: async () => new Response(), api: { getSession: async () => null } };
const app = createApp({
  getPool: () => ({ query: async () => ({ rows: [] }) as never, end: async () => {} }),
  getAuth: () => auth,
  fetch: fakeFetch,
});
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
const env = (key = "test-key") =>
  ({ GEOAPIFY_API_KEY: key, SEARCH_LIMIT: { limit: async () => ({ success: limitOk }) } }) as unknown as Env;
const get = (path: string, e = env()) => app.request(path, {}, e, ctx);

beforeEach(() => {
  answers = {};
  calls = [];
  limitOk = true;
});

describe("/api/places", () => {
  it("says so when online search isn't set up", async () => {
    const res = await get("/api/places/search?q=amsterdam", env(""));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "not-set-up" });
    expect(calls).toEqual([]);
  });

  it("passes the search answer through, asking in English with the key", async () => {
    answers.search = { results: [{ place_id: "51abc", name: "Amsterdam" }] };
    const res = await get("/api/places/search?q=Amsterdam");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(answers.search);
    const url = calls[0];
    expect(url.pathname).toBe("/v1/geocode/autocomplete");
    expect(url.searchParams.get("text")).toBe("amsterdam");
    expect(url.searchParams.get("apiKey")).toBe("test-key");
    expect(url.searchParams.get("lang")).toBe("en");
  });

  it("passes a place's details through", async () => {
    answers.ams00000001 = { features: [{ properties: { feature_type: "details" }, geometry: null }] };
    const res = await get("/api/places/outline/ams00000001");
    expect(await res.json()).toEqual(answers.ams00000001);
    expect(calls[0].pathname).toBe("/v2/place-details");
  });

  it("never sends the key to the app", async () => {
    answers.search = { results: [] };
    const res = await get("/api/places/search?q=amsterdam");
    expect(await res.text()).not.toContain("test-key");
  });

  it("refuses empty or overlong searches and odd ids without asking Geoapify", async () => {
    expect((await get("/api/places/search?q=a")).status).toBe(400);
    expect((await get(`/api/places/search?q=${"x".repeat(101)}`)).status).toBe(400);
    expect((await get("/api/places/outline/not!an!id")).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("limits searches per address", async () => {
    limitOk = false;
    expect((await get("/api/places/search?q=amsterdam")).status).toBe(429);
  });

  it("answers 404 for a missing place and 502 when the service fails", async () => {
    expect((await get("/api/places/outline/missing0001")).status).toBe(404);
    answers.search = "fail";
    expect((await get("/api/places/search?q=amsterdam")).status).toBe(502);
  });
});
