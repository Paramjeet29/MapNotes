import { useMemo, useState } from "react";
import { useOnlineSearch } from "../hooks/useOnlineSearch";
import type { PlaceChoice } from "../lib/choices";
import { norm, placeSubtitle, searchPlaces, type Place } from "../lib/places";
import { OnlineResults } from "./MarkSheet";
import { Icon } from "./ui";

/**
 * Search for one more place inside a sheet: built-in places first, then places found online.
 * exclude: ids already chosen, left out of the list.
 */
export function PlacePicker(props: {
  places: Place[] | null;
  exclude: string[];
  onPick: (c: PlaceChoice) => void;
  placeholder?: string;
}) {
  const [q, setQ] = useState("");
  const local = useMemo(
    () => (props.places ? searchPlaces(props.places, q, 6).filter((p) => !props.exclude.includes(p.id)) : []),
    [props.places, q, props.exclude],
  );
  const search = useOnlineSearch(q);
  // Online duplicates of built-in Indian places are left out, as in the main search.
  const online =
    search.state === "done"
      ? {
          ...search,
          results: search.results.filter(
            (p) =>
              !props.exclude.includes(p.key) &&
              !(local.some((l) => norm(l.name) === norm(p.name)) && /(^|, )India$/.test(p.context)),
          ),
        }
      : search;

  return (
    <div className="place-picker">
      <label className="field">
        <span className="sr-only">Place to add</span>
        <input
          autoFocus
          value={q}
          placeholder={props.placeholder ?? "Pakistan, Gujarat, Asia, Kyoto…"}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (local[0]) props.onPick({ kind: "built-in", place: local[0] });
            else if (online.state === "done" && online.results[0]) props.onPick({ kind: "online", place: online.results[0] });
          }}
        />
      </label>
      {local.length > 0 && (
        <ul className="online-results local-results" role="listbox" aria-label="Places on this device">
          {local.map((p) => (
            <li key={p.id} role="option" aria-selected={false} onClick={() => props.onPick({ kind: "built-in", place: p })}>
              <Icon name="map" size={16} />
              <span className="name">{p.name}</span>
              <span className="meta">{placeSubtitle(p)}</span>
            </li>
          ))}
        </ul>
      )}
      <OnlineResults search={online} onPick={(p) => props.onPick({ kind: "online", place: p })} />
    </div>
  );
}
