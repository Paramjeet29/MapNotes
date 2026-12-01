import { useEffect, useState } from "react";
import { onlineSearchAvailable, OnlineError, searchOnline, type OnlinePlace } from "../lib/online";

export type OnlineSearch =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "done"; results: OnlinePlace[] }
  | { state: "error"; message: string };

/**
 * Asks the online place search once typing pauses. Each new search cancels the last, so a
 * slow answer never replaces a newer one. Three letters at least, to spare the free allowance.
 */
export function useOnlineSearch(q: string, enabled = true): OnlineSearch {
  const [result, setResult] = useState<OnlineSearch>({ state: "idle" });
  const text = q.trim();
  useEffect(() => {
    if (!enabled || text.length < 3 || !onlineSearchAvailable()) {
      setResult({ state: "idle" });
      return;
    }
    const ctrl = new AbortController();
    setResult({ state: "loading" });
    const t = setTimeout(() => {
      searchOnline(text, ctrl.signal)
        .then((results) => setResult({ state: "done", results }))
        .catch((e) => {
          if (ctrl.signal.aborted) return;
          setResult({
            state: "error",
            message: e instanceof OnlineError ? e.message : "The place search didn't answer. Try again in a moment.",
          });
        });
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text, enabled]);
  return result;
}
