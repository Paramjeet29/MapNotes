import { useState } from "react";
import { useOnlineSearch } from "../hooks/useOnlineSearch";
import type { PinMark } from "../lib/mapElements";
import type { OnlinePlace } from "../lib/online";
import { Dialog, Icon, type IconName } from "./ui";

/**
 * "Mark a place": search any place, pick it, and a dot with its name lands on the page.
 * The places already marked are listed under it, each with a way to take it off.
 */
export function MarkSheet(props: {
  marks: PinMark[];
  onPick: (p: OnlinePlace) => void;
  onRemove: (mark: PinMark) => void;
  onCancel: () => void;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<OnlinePlace | null>(null);
  const search = useOnlineSearch(q);
  const results = search.state === "done" ? search.results : [];
  // A new search clears a pick that's no longer in the list.
  const chosen = picked && results.some((r) => r.id === picked.id) ? picked : null;

  return (
    <Dialog
      title="Mark a place"
      closeButton
      onClose={props.onCancel}
      actions={
        <>
          <button className="btn" onClick={props.onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!chosen} onClick={() => chosen && props.onPick(chosen)}>
            {chosen ? `Mark ${chosen.name}` : "Mark the place"}
          </button>
        </>
      }
    >
      <p>Find a city, river, peak or site. A dot and its name go on the map, and you can move them after.</p>
      <label className="field">
        Place to mark
        <input
          type="search"
          autoFocus
          value={q}
          placeholder="Jaisalmer, Mount Abu, Kandla…"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const p = chosen ?? results[0];
            if (p) props.onPick(p);
          }}
        />
      </label>
      <OnlineResults search={search} onPick={setPicked} selectedId={chosen?.id} icon="pin" />

      {props.marks.length > 0 && (
        <div className="sheet-section">
          <h3>Marked on this page</h3>
          <ul className="row-list">
            {props.marks.map((m) => (
              <li key={m.group} className="row">
                <span className="row-text">
                  <strong>{m.name}</strong>
                </span>
                <button
                  className="btn btn-quiet btn-icon"
                  aria-label={`Remove the ${m.name} mark`}
                  title="Remove the mark"
                  onClick={() => props.onRemove(m)}
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}

/** The results of an online search, with what to say while waiting or when it fails. */
export function OnlineResults(props: {
  search: ReturnType<typeof useOnlineSearch>;
  onPick: (p: OnlinePlace) => void;
  /** Keyboard highlight in the home search. */
  active?: number;
  /** The row picked in a sheet, waiting for its button. */
  selectedId?: string;
  idPrefix?: string;
  onHover?: (i: number) => void;
  /** Shown when the results follow the built-in places: "Found online". */
  heading?: boolean;
  icon?: IconName;
}) {
  const { search } = props;
  if (search.state === "idle") return null;
  const head = props.heading && (
    <h3 className="list-head online">
      <Icon name="globe" size={16} /> Found online
    </h3>
  );
  if (search.state === "loading")
    return (
      <>
        {head}
        <p className="list-status">Looking further…</p>
      </>
    );
  if (search.state === "error")
    return (
      <>
        {head}
        <p className="list-status">{search.message}</p>
      </>
    );
  if (!search.results.length)
    return (
      <>
        {head}
        <p className="list-status">Nothing more found.</p>
      </>
    );
  return (
    <>
      {head}
      <ul className="online-results" role="listbox" aria-label="Places found online">
        {search.results.map((p, i) => (
          <li
            key={p.id}
            id={props.idPrefix ? `${props.idPrefix}-${i}` : undefined}
            className="opt"
            role="option"
            aria-selected={props.active === i || props.selectedId === p.id}
            onPointerEnter={() => props.onHover?.(i)}
            onClick={() => props.onPick(p)}
          >
            {props.icon && <Icon name={props.icon} />}
            <span className="name">{p.name}</span>
            <span className="meta">
              {p.kind}
              {p.context ? ` in ${p.context}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className="list-credit">Search by Geoapify · © OpenStreetMap contributors</p>
    </>
  );
}
