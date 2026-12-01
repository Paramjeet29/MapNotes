import { useEffect, useState } from "react";

// Hash routes (#/p/in-rajasthan) need nothing from the server, so every screen
// opens offline from the home-screen app too.
export type Route = { name: "home" } | { name: "page"; placeId: string } | { name: "login" };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  const page = /^\/p\/([a-z0-9-]{1,120})$/.exec(path);
  if (page) return { name: "page", placeId: page[1] };
  if (path === "/login") return { name: "login" };
  return { name: "home" };
}

export const go = (path: string) => {
  window.location.hash = path;
};
export const pagePath = (placeId: string) => `/p/${placeId}`;

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", then a date. */
export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) {
    const d = Math.floor(s / 86400);
    return d === 1 ? "yesterday" : `${d} days ago`;
  }
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
