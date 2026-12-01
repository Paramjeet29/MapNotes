import { useId, useMemo, useRef, useState } from "react";
import { go, pagePath } from "../lib/router";
import { placeSubtitle, searchPlaces, type Place } from "../lib/places";
import { Icon, useDismiss } from "./ui";

export function SearchBox(props: { places: Place[] | null; error: boolean; withNotes: Set<string> }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const listId = useId();
  useDismiss(open, () => setOpen(false), wrap);

  const results = useMemo(() => (props.places ? searchPlaces(props.places, q, 12) : []), [props.places, q]);

  const choose = (p: Place) => {
    setOpen(false);
    go(pagePath(p.id));
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!results.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[active] ?? results[0]);
    }
  };

  const showList = open && q.trim().length > 0;

  return (
    <div className="search" ref={wrap}>
      <label className="search-field">
        <Icon name="search" />
        <span className="sr-only">Search for a country, state or district</span>
        <input
          type="search"
          value={q}
          placeholder={props.error ? "Connect to the internet to load the place list" : "Rajasthan, Jaipur, China…"}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && results[active] ? `${listId}-${active}` : undefined}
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
        <ul className="search-results" id={listId} role="listbox">
          {!props.places ? (
            <li className="search-empty">Loading places…</li>
          ) : results.length === 0 ? (
            <li className="search-empty">No place called "{q.trim()}". Try another spelling.</li>
          ) : (
            results.map((p, i) => (
              <li
                key={p.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onPointerEnter={() => setActive(i)}
                onClick={() => choose(p)}
              >
                <span className="name">{p.name}</span>
                <span className="meta">
                  {props.withNotes.has(p.id) && <span className="has-notes">Has notes · </span>}
                  {placeSubtitle(p)}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
