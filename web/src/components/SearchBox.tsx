import { useId, useMemo, useRef, useState } from "react";
import { useOnlineSearch } from "../hooks/useOnlineSearch";
import type { OnlinePlace } from "../lib/online";
import { norm, placeSubtitle, searchPlaces, type Place } from "../lib/places";
import { OnlineResults } from "./MarkSheet";
import { Icon, useDismiss } from "./ui";

/**
 * Built-in places first (they work offline and follow India's official map), then places
 * found online for anything else: cities, lakes, parks, other countries' provinces.
 */
export function SearchBox(props: {
  places: Place[] | null;
  error: boolean;
  /** How many notes each place has (built-in id, or an online place's key). */
  noteCounts: Map<string, number>;
  onPick: (place: Place) => void;
  onPickOnline: (place: OnlinePlace) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const listId = useId();
  useDismiss(open, () => setOpen(false), wrap);

  const results = useMemo(() => (props.places ? searchPlaces(props.places, q, 8) : []), [props.places, q]);
  const search = useOnlineSearch(q, open);
  // An Indian state or district found online is already built in, with India's official borders.
  const online = useMemo(() => {
    if (search.state !== "done") return [];
    const local = new Set(results.map((p) => norm(p.name)));
    return search.results.filter((p) => !(local.has(norm(p.name)) && /(^|, )India$/.test(p.context)));
  }, [search, results]);
  // When everything found online is already built in, say nothing rather than "nothing more".
  const onlineSearch =
    search.state !== "done" ? search
    : online.length || !search.results.length ? { ...search, results: online }
    : ({ state: "idle" } as const);
  const total = results.length + online.length;

  const choose = (i: number) => {
    setOpen(false);
    if (i < results.length) props.onPick(results[i]);
    else if (online[i - results.length]) props.onPickOnline(online[i - results.length]);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!total) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % total);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + total) % total);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(Math.min(active, total - 1));
    }
  };

  const showList = open && q.trim().length > 0;
  const waiting = search.state === "loading" || search.state === "idle";

  return (
    <div className="search" ref={wrap}>
      <label className="search-field">
        <Icon name="search" />
        <span className="sr-only">Search for any place: the world, a continent, a country, a state, a city</span>
        <input
          type="search"
          value={q}
          placeholder={props.error ? "Connect to the internet to load the place list" : "Rajasthan, Jaipur, China, Asia, Amsterdam…"}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={
            !showList || active >= total ? undefined
            : active < results.length ? `${listId}-${active}`
            : `${listId}-online-${active - results.length}`
          }
          disabled={props.error && !props.places}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
        />
      </label>

      {showList && (
        <div className="search-results" id={listId}>
          <ul role="listbox" aria-label="Places on this device">
            {!props.places ? (
              <li className="search-empty">Loading places…</li>
            ) : results.length === 0 && !waiting && !online.length ? (
              <li className="search-empty">No place called "{q.trim()}". Try another spelling.</li>
            ) : (
              results.map((p, i) => (
                <li
                  key={p.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => choose(i)}
                >
                  <span className="name">{p.name}</span>
                  <span className="meta">
                    {!!props.noteCounts.get(p.id) && (
                      <span className="has-notes">
                        {props.noteCounts.get(p.id) === 1 ? "1 note" : `${props.noteCounts.get(p.id)} notes`} ·{" "}
                      </span>
                    )}
                    {placeSubtitle(p)}
                  </span>
                </li>
              ))
            )}
          </ul>
          <OnlineResults
            search={onlineSearch}
            onPick={(p) => choose(results.length + online.indexOf(p))}
            active={active - results.length}
            idPrefix={`${listId}-online`}
            onHover={(i) => setActive(results.length + i)}
          />
        </div>
      )}
    </div>
  );
}
