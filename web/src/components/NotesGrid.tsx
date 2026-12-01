import { useEffect, useMemo, useState } from "react";
import { placeKind, TYPE_LABEL, type Place, type PlaceType } from "../lib/places";
import { go, pagePath, timeAgo } from "../lib/router";
import { deletePage, loadThumbs, type PageIndexItem } from "../lib/storage";
import { scheduleSync } from "../lib/sync";
import { Icon, Sheet, toast } from "./ui";

type Filter = "all" | PlaceType;
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "region", label: "World" },
  { id: "country", label: "Countries" },
  { id: "state", label: "States" },
  { id: "district", label: "Districts" },
  { id: "place", label: "Other places" },
];

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The line under a note's name: which place it's on, said plainly. */
function cardKind(p: PageIndexItem, place: Place | undefined) {
  if ((p.places?.length ?? 0) > 1) return p.name; // "Rajasthan + Gujarat"
  if (!place) return p.type === "place" ? p.name : TYPE_LABEL[p.type];
  // A note with its own name also says which place it's on.
  return p.title === p.name ? placeKind(place) : `${place.name}, ${lower(placeKind(place))}`;
}

export function NotesGrid(props: {
  /** null while the list is still being read from the device. */
  pages: PageIndexItem[] | null;
  places: Map<string, Place>;
  signedIn: boolean;
  /** Places to start from when there are no notes yet. */
  starters: Place[];
  onStart: (place: Place) => void;
  onNew: () => void;
}) {
  const pages = props.pages ?? [];
  const [filter, setFilter] = useState<Filter>("all");
  const [thumbs, setThumbs] = useState<Record<string, string | undefined>>({});
  const [toDelete, setToDelete] = useState<PageIndexItem | null>(null);

  useEffect(() => {
    let live = true;
    const ids = (props.pages ?? []).map((p) => p.id);
    loadThumbs(ids).then((list) => {
      if (live) setThumbs(Object.fromEntries(ids.map((id, i) => [id, list[i]])));
    });
    return () => {
      live = false;
    };
  }, [props.pages]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: pages.length, region: 0, country: 0, state: 0, district: 0, place: 0 };
    for (const p of pages) c[p.type]++;
    return c;
  }, [pages]);

  // Deleting the last note of the kind being shown goes back to all of them.
  useEffect(() => {
    if (filter !== "all" && counts[filter] === 0) setFilter("all");
  }, [filter, counts]);

  const shown = filter === "all" ? pages : pages.filter((p) => p.type === filter);

  const confirmDelete = async () => {
    if (!toDelete) return;
    await deletePage(toDelete.id);
    scheduleSync(0);
    toast(`Deleted ${toDelete.title}.`);
    setToDelete(null);
  };

  return (
    <section className="home-main" aria-labelledby="notes-title">
      <div className="notes-head">
        <h1 id="notes-title">My notes</h1>
        {pages.length > 0 && (
          <div className="filters" role="group" aria-label="Show">
            {/* Kinds with no notes are left out, but never the one being shown. */}
            {FILTERS.filter((f) => f.id === "all" || f.id === filter || counts[f.id] > 0).map((f) => (
              <button key={f.id} className="btn chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label} <span className="count">{counts[f.id]}</span>
              </button>
            ))}
          </div>
        )}
        {pages.length > 0 && (
          <button className="btn btn-primary notes-new" onClick={props.onNew}>
            <Icon name="plus" /> New note
          </button>
        )}
      </div>

      {props.pages === null ? (
        <div className="grid" aria-busy="true" aria-label="Loading your notes">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton" aria-hidden="true">
              <div className="sk" style={{ aspectRatio: "8 / 5" }} />
              <div className="sk" style={{ height: 16, width: "70%" }} />
              <div className="sk" style={{ height: 12, width: "45%" }} />
            </div>
          ))}
        </div>
      ) : pages.length === 0 ? (
        <div className="empty">
          <svg width="260" height="170" viewBox="0 0 260 170" aria-hidden="true">
            <rect x="1" y="1" width="258" height="168" rx="4" fill="#fff" stroke="var(--line)" />
            <path d="M1 43H259M1 85H259M1 127H259M65 1V169M130 1V169M195 1V169" stroke="var(--line-soft)" />
            <path
              d="M92 58L128 36L160 44L186 64L190 98L164 116L150 142L122 132L108 108L84 100Z"
              fill="none"
              stroke="var(--field)"
              strokeWidth="1.6"
              strokeDasharray="5 5"
              strokeLinejoin="round"
            />
            <path d="M136 82c8-10 22-8 24 2" fill="none" stroke="var(--blue)" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <h2>Your first map page starts with a search</h2>
          <p>
            Search for a place above, then write on its map. Every page saves by itself, and its notes are kept here.
          </p>
          {props.starters.length > 0 && (
            <div className="empty-starts">
              {props.starters.map((p) => (
                <button key={p.id} className="btn" onClick={() => props.onStart(p)}>
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="grid">
          {shown.map((p) => {
            const place = props.places.get(p.placeId);
            return (
              <article key={p.id} className="card">
                <button className="card-open" onClick={() => go(pagePath(p.id))}>
                  <div className="card-thumb">
                    {thumbs[p.id] ? (
                      // An <img> can't run scripts, whatever the picture holds.
                      <img src={thumbs[p.id]} alt="" loading="lazy" />
                    ) : (
                      <span className="placeholder">
                        <Icon name="map" size={40} />
                      </span>
                    )}
                  </div>
                  <div className="card-body">
                    <span className="card-name">{p.title}</span>
                    <span className="card-kind">{cardKind(p, place)}</span>
                    <span className="card-when">
                      {props.signedIn &&
                        (p.dirty ? (
                          <svg width="10" height="10" aria-hidden="true">
                            <circle cx="5" cy="5" r="3.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
                          </svg>
                        ) : (
                          <svg width="10" height="10" role="img" aria-label="Synced">
                            <circle cx="5" cy="5" r="4.5" fill="var(--forest)" />
                          </svg>
                        ))}
                      {props.signedIn && p.dirty ? "Waiting to sync" : `Edited ${timeAgo(p.updatedAt)}`}
                    </span>
                  </div>
                </button>
                <button
                  className="btn btn-icon card-delete"
                  aria-label={`Delete ${p.title}`}
                  title="Delete"
                  onClick={() => setToDelete(p)}
                >
                  <Icon name="trash" />
                </button>
              </article>
            );
          })}
        </div>
      )}

      {toDelete && (
        <Sheet
          title={`Delete “${toDelete.title}”?`}
          confirmLabel="Delete note"
          danger
          onConfirm={confirmDelete}
          onCancel={() => setToDelete(null)}
        >
          <p>
            The page and everything written on it are removed from this device
            {props.signedIn ? " and from your other devices" : ""}. This can't be undone.
          </p>
        </Sheet>
      )}
    </section>
  );
}
