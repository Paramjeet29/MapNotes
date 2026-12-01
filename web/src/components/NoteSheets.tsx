import { useState } from "react";
import { placeSubtitle, type Place } from "../lib/places";
import { go, pagePath, timeAgo } from "../lib/router";
import { cleanTitle, suggestTitle } from "../lib/notes";
import { createPage, type PageIndexItem } from "../lib/storage";
import { scheduleSync } from "../lib/sync";
import { placeAt } from "../lib/locate";
import { OnlineError, onlineOutline, type OnlinePlace } from "../lib/online";
import { Sheet, toast } from "./ui";

/**
 * Shown when a place is picked in search: the notes already on that place to reopen,
 * and a name for a new one.
 */
export function PickNoteSheet(props: { place: Place; notes: PageIndexItem[]; onClose: () => void }) {
  const { place, notes } = props;
  const [title, setTitle] = useState(() => suggestTitle(place.name, notes));
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const page = await createPage(place, cleanTitle(title) || suggestTitle(place.name, notes));
      scheduleSync();
      go(pagePath(page.id));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={place.name}
      confirmLabel="Create note"
      busy={busy}
      focusConfirm={false}
      onConfirm={() => void create()}
      onCancel={props.onClose}
    >
      <p>{placeSubtitle(place)}</p>
      {notes.length > 0 && (
        <>
          <p>
            You have {notes.length === 1 ? "a note" : `${notes.length} notes`} on {place.name}. Open one, or start a
            new one below.
          </p>
          <ul className="note-list">
            {notes.map((n) => (
              <li key={n.id}>
                <button onClick={() => go(pagePath(n.id))}>
                  <span className="name">{n.title}</span>
                  <span className="meta">{timeAgo(n.updatedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <label className="field">
        <span>{notes.length ? "Name for a new note" : "Name this note"}</span>
        <input
          // With notes to pick from, the keyboard would only cover them; without, naming is next.
          // Focused as the sheet appears (still inside the tap), so iPadOS shows the keyboard.
          autoFocus={notes.length === 0}
          // Selected, so typing replaces the suggestion.
          onFocus={(e) => e.currentTarget.select()}
          value={title}
          maxLength={120}
          enterKeyHint="done"
          placeholder={`${place.name} rivers`}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void create();
            }
          }}
        />
      </label>
    </Sheet>
  );
}

/**
 * Shown when a place found online is picked. A place with a border (a city, a lake, a park)
 * becomes its own page; a single spot (a peak, a monument) is pinned on the built-in map it's in.
 */
export function OnlineNoteSheet(props: {
  place: OnlinePlace;
  notes: PageIndexItem[];
  places: Place[] | null;
  onClose: () => void;
}) {
  const { place, notes } = props;
  const [title, setTitle] = useState(() => suggestTitle(place.name, notes));
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const name = cleanTitle(title) || suggestTitle(place.name, notes);
      const got = await onlineOutline(place.id);
      let page;
      if (got.outline) {
        // The search result's name is in English; the details often carry the local one.
        const full = [place.name, place.context].filter(Boolean).join(", ");
        page = await createPage({ id: place.key, name: cleanTitle(full), type: "place" }, name, { outline: got.outline });
      } else {
        const [lon, lat] = got.point ?? [place.lon, place.lat];
        if (!props.places) throw new OnlineError("The place list is still loading. Try again in a moment.");
        const home = await placeAt(props.places, lon, lat, place.context);
        if (!home) throw new OnlineError(`There's no map here for ${place.name} yet.`);
        page = await createPage(home, name, { pins: [{ name: place.name, lon, lat }] });
      }
      scheduleSync();
      go(pagePath(page.id));
    } catch (e) {
      toast(e instanceof OnlineError ? e.message : "That place didn't load. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={place.name}
      confirmLabel={busy ? "Getting the map…" : "Create note"}
      busy={busy}
      focusConfirm={false}
      onConfirm={() => void create()}
      onCancel={props.onClose}
    >
      <p>
        {place.kind}
        {place.context ? ` · ${place.context}` : ""}
      </p>
      {notes.length > 0 && (
        <ul className="note-list">
          {notes.map((n) => (
            <li key={n.id}>
              <button onClick={() => go(pagePath(n.id))}>
                <span className="name">{n.title}</span>
                <span className="meta">{timeAgo(n.updatedAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p>
        If it has a border, its outline opens as a page. If it's a single spot, like a peak or a monument, it's
        marked on the map it's in.
      </p>
      <label className="field">
        <span>{notes.length ? "Name for a new note" : "Name this note"}</span>
        <input
          autoFocus={notes.length === 0}
          onFocus={(e) => e.currentTarget.select()}
          value={title}
          maxLength={120}
          enterKeyHint="done"
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void create();
            }
          }}
        />
      </label>
    </Sheet>
  );
}
