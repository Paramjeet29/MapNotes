import { useEffect, useState } from "react";
import { useOnlineSearch } from "../hooks/useOnlineSearch";
import type { OnlinePlace } from "../lib/online";
import { Icon } from "./ui";

/** "Mark a place": search any place, tap it, and a dot with its name lands on the page. */
export function MarkSheet(props: { onPick: (p: OnlinePlace) => void; onCancel: () => void }) {
  const [q, setQ] = useState("");
  const search = useOnlineSearch(q);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onCancel]);

  return (
    <div className="sheet-backdrop" onClick={props.onCancel}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="mark-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="mark-title">Mark a place</h2>
        <p>A city, a mountain, a lake, a port: it's marked with a dot and its name.</p>
        <label className="field">
          <span className="sr-only">Place to mark</span>
          <input
            autoFocus
            value={q}
            placeholder="Jaisalmer, Mount Abu, Kandla…"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && search.state === "done" && search.results[0]) props.onPick(search.results[0]);
            }}
          />
        </label>
        <OnlineResults search={search} onPick={props.onPick} />
        <div className="sheet-actions">
          <button className="btn" onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/** The results of an online search, with what to say while waiting or when it fails. */
export function OnlineResults(props: {
  search: ReturnType<typeof useOnlineSearch>;
  onPick: (p: OnlinePlace) => void;
  active?: number;
  idPrefix?: string;
  onHover?: (i: number) => void;
}) {
  const { search } = props;
  if (search.state === "idle") return null;
  if (search.state === "loading") return <div className="online-status">Looking further…</div>;
  if (search.state === "error") return <div className="online-status">{search.message}</div>;
  if (!search.results.length) return <div className="online-status">Nothing more found.</div>;
  return (
    <>
      <ul className="online-results" role="listbox">
        {search.results.map((p, i) => (
          <li
            key={p.id}
            id={props.idPrefix ? `${props.idPrefix}-${i}` : undefined}
            role="option"
            aria-selected={props.active === i}
            onPointerEnter={() => props.onHover?.(i)}
            onClick={() => props.onPick(p)}
          >
            <Icon name="globe" size={16} />
            <span className="name">{p.name}</span>
            <span className="meta">
              {p.kind}
              {p.context ? ` · ${p.context}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <div className="online-credit">Search by Geoapify · © OpenStreetMap contributors</div>
    </>
  );
}
