import { useEffect, useMemo, useState } from "react";
import { placeSubtitle, type Place, type PlaceType } from "../lib/places";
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

export function NotesGrid(props: {
  pages: PageIndexItem[];
  places: Map<string, Place>;
  signedIn: boolean;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [thumbs, setThumbs] = useState<Record<string, string | undefined>>({});
  const [toDelete, setToDelete] = useState<PageIndexItem | null>(null);

  useEffect(() => {
    let live = true;
    const ids = props.pages.map((p) => p.id);
    loadThumbs(ids).then((list) => {
      if (live) setThumbs(Object.fromEntries(ids.map((id, i) => [id, list[i]])));
    });
    return () => {
      live = false;
    };
  }, [props.pages]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: props.pages.length, region: 0, country: 0, state: 0, district: 0, place: 0 };
    for (const p of props.pages) c[p.type]++;
    return c;
  }, [props.pages]);

  const shown = filter === "all" ? props.pages : props.pages.filter((p) => p.type === filter);

  const confirmDelete = async () => {
    if (!toDelete) return;
    await deletePage(toDelete.id);
    scheduleSync(0);
    toast(`Deleted ${toDelete.title}.`);
    setToDelete(null);
  };

  return (
    <section aria-labelledby="notes-title">
      <div className="notes-head">
        <h2 id="notes-title">My Notes</h2>
        {props.pages.length > 0 && (
          <div className="filters" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                className="chip"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                disabled={f.id !== "all" && counts[f.id] === 0}
              >
                {f.label}
                <span className="count">{counts[f.id]}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {props.pages.length === 0 ? (
        <div className="empty">
          <strong>No notes yet</strong>
          Search for a place above, then write on its map. Every page saves by itself.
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
                    <div className="card-name">{p.title}</div>
                    <div className="card-meta">
                      {props.signedIn && (
                        <span
                          className={`dot ${p.dirty ? "dot-wait" : "dot-ok"}`}
                          title={p.dirty ? "Waiting to sync" : "Synced"}
                          aria-label={p.dirty ? "Waiting to sync" : "Synced"}
                        />
                      )}
                      <span>
                        {/* A note with its own name says which place it's on. */}
                        {p.title !== p.name
                          ? p.name
                          : (p.places?.length ?? 0) > 1
                            ? `${p.places!.length} places`
                            : place
                              ? placeSubtitle(place)
                              : p.type}{" "}
                        · {timeAgo(p.updatedAt)}
                      </span>
                    </div>
                  </div>
                </button>
                <button
                  className="card-delete"
                  aria-label={`Delete ${p.title}`}
                  title="Delete"
                  onClick={() => setToDelete(p)}
                >
                  <Icon name="trash" size={18} />
                </button>
              </article>
            );
          })}
        </div>
      )}

      {toDelete && (
        <Sheet
          title={`Delete ${toDelete.title}?`}
          confirmLabel="Delete"
          danger
          onConfirm={confirmDelete}
          onCancel={() => setToDelete(null)}
        >
          <p>
            Your notes on this page will be deleted
            {props.signedIn ? " on every device" : ""}. This can't be undone.
          </p>
        </Sheet>
      )}
    </section>
  );
}
