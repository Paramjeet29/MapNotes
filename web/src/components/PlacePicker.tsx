import { useMemo, useState } from "react";
import { useOnlineSearch } from "../hooks/useOnlineSearch";
import { choiceId, type PlaceChoice } from "../lib/choices";
import { norm, placeKind, searchPlaces, type Place } from "../lib/places";
import { OnlineResults } from "./MarkSheet";
import { Icon } from "./ui";

/**
 * Search for one more place inside a sheet: built-in places first, then places found online.
 * exclude: ids already chosen, left out of the list. selected: the row picked so far, when the
 * sheet asks to confirm with a button (Add a place) rather than taking a tap as the choice.
 */
export function PlacePicker(props: {
  places: Place[] | null;
  exclude: string[];
  onPick: (c: PlaceChoice) => void;
  selected?: PlaceChoice | null;
  label?: string;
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
  const selectedId = props.selected ? choiceId(props.selected) : null;

  return (
    <div className="place-picker">
      <label className="field">
        {props.label ?? "Place"}
        <input
          type="search"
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
        <ul className="option-list" role="listbox" aria-label="Places in Map Notes">
          {local.map((p) => (
            <li
              key={p.id}
              className="opt"
              role="option"
              aria-selected={selectedId === p.id}
              onClick={() => props.onPick({ kind: "built-in", place: p })}
            >
              <Icon name="map" />
              <span className="name">{p.name}</span>
              <span className="meta">{placeKind(p)}</span>
            </li>
          ))}
        </ul>
      )}
      <OnlineResults
        search={online}
        onPick={(p) => props.onPick({ kind: "online", place: p })}
        selectedId={props.selected?.kind === "online" ? props.selected.place.id : undefined}
        icon="globe"
        heading={local.length > 0}
      />
    </div>
  );
}
