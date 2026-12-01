import { useState } from "react";
import { choiceId, joinNames, resolveChoice, type PlaceChoice, type Resolved } from "../lib/choices";
import { placeAt } from "../lib/locate";
import { cleanTitle, suggestTitle } from "../lib/notes";
import { OnlineError } from "../lib/online";
import { placeKind, placeVersion, type Place } from "../lib/places";
import { go, pagePath, timeAgo } from "../lib/router";
import { createPage, notesOn, type PageIndexItem } from "../lib/storage";
import { scheduleSync } from "../lib/sync";
import { PlacePicker } from "./PlacePicker";
import { Dialog, Icon, toast } from "./ui";

/** Places one page can hold. More would be a continent page. */
const MAX_PLACES = 6;

const where = (c: PlaceChoice) =>
  c.kind === "built-in" ? placeKind(c.place) : [c.place.kind, c.place.context].filter(Boolean).join(" in ");

/**
 * Shown when a place is picked in search: the notes already on it to reopen, a name for a new
 * one, and "Add another place" to put several places on one page (India + Pakistan).
 */
export function NewNoteSheet(props: {
  first: PlaceChoice;
  pages: PageIndexItem[];
  places: Place[] | null;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<PlaceChoice[]>([props.first]);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const one = chosen.length === 1;
  const existing = one ? props.pages.filter((p) => notesOn(p, choiceId(chosen[0]))) : [];
  const suggested = suggestTitle(joinNames(chosen.map((c) => c.place.name)), existing);
  // The name follows the places chosen until the person types their own.
  const [typed, setTyped] = useState<string | null>(null);
  const title = typed ?? suggested;

  const add = (c: PlaceChoice) => {
    setAdding(false);
    if (chosen.some((x) => choiceId(x) === choiceId(c))) return;
    setChosen((list) => [...list, c]);
  };
  const remove = (id: string) => setChosen((list) => list.filter((c) => choiceId(c) !== id));

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const name = cleanTitle(title) || suggested;
      if (one && chosen[0].kind === "built-in") {
        // One built-in place: drawn from its own file when the page opens.
        const page = await createPage(chosen[0].place, name);
        scheduleSync();
        go(pagePath(page.id));
        return;
      }
      const resolved = await Promise.all(chosen.map(resolveChoice));
      const outlines = resolved.filter((r): r is Extract<Resolved, { kind: "outline" }> => r.kind === "outline");
      const pins = resolved.flatMap((r) => (r.kind === "pin" ? [r.pin] : []));
      let page;

      if (!outlines.length) {
        // Only single spots: pinned on the built-in map the first one is in.
        const first = resolved[0] as Extract<Resolved, { kind: "pin" }>;
        if (!props.places) throw new OnlineError("The place list is still loading. Try again in a moment.");
        const home = await placeAt(props.places, first.pin.lon, first.pin.lat, first.where);
        if (!home) throw new OnlineError(`There's no map here for ${first.pin.name} yet.`);
        page = await createPage(home, name, { pins });
      } else if (one && chosen[0].kind === "online") {
        // One place found online: its outline travels with the note.
        const c = chosen[0].place;
        const full = [c.name, c.context].filter(Boolean).join(", ");
        page = await createPage({ id: outlines[0].placeId, name: cleanTitle(full), type: "place" }, name, {
          outline: outlines[0].fc,
        });
      } else {
        // Several places on one page, drawn together; spots among them become pins.
        const main = outlines[0];
        const builtIn = chosen.flatMap((c) => (c.kind === "built-in" ? [c.place] : []));
        const newest = builtIn.map(placeVersion).sort().at(-1);
        page = await createPage(
          { id: main.placeId, name: cleanTitle(joinNames(outlines.map((o) => o.name))), type: main.type },
          name,
          {
            parts: outlines.map((o) =>
              o.file
                ? { placeId: o.placeId, name: o.name, type: o.type, file: o.file }
                : { placeId: o.placeId, name: o.name, type: o.type, outline: o.fc },
            ),
            places: outlines.map((o) => o.placeId),
            pins,
            ...(newest ? { dataVersion: newest } : {}),
          },
        );
      }
      scheduleSync();
      go(pagePath(page.id));
    } catch (e) {
      toast(e instanceof OnlineError ? e.message : "A place didn't load. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="New note"
      closeButton
      wide
      onClose={props.onClose}
      actions={
        <>
          <button className="btn" onClick={props.onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void create()} disabled={busy}>
            {busy ? "Getting the map…" : "Create note"}
          </button>
        </>
      }
    >
      <div className="sheet-section">
        <h3>{one ? "Place on this page" : "Places on this page"}</h3>
        {!one && <p>These places go on one page, drawn together at their real sizes.</p>}
        <ul className="row-list">
          {chosen.map((c) => (
            <li key={choiceId(c)} className="row">
              <span className="row-text">
                <strong>{c.place.name}</strong>
                <span>{where(c)}</span>
              </span>
              {!one && (
                <button
                  className="btn btn-quiet btn-icon"
                  aria-label={`Remove ${c.place.name}`}
                  title="Remove"
                  onClick={() => remove(choiceId(c))}
                >
                  <Icon name="close" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {adding ? (
          <PlacePicker places={props.places} exclude={chosen.map(choiceId)} onPick={add} label="Another place" />
        ) : (
          chosen.length < MAX_PLACES && (
            <button className="btn btn-quiet btn-link" onClick={() => setAdding(true)}>
              <Icon name="plus" /> Add another place
            </button>
          )
        )}
      </div>

      {existing.length > 0 && (
        <div className="sheet-section">
          <h3>You already have {existing.length === 1 ? "a note" : `${existing.length} notes`} on {chosen[0].place.name}</h3>
          <ul className="row-list">
            {existing.map((n) => (
              <li key={n.id}>
                <button className="note-link" onClick={() => go(pagePath(n.id))}>
                  <span className="name">{n.title}</span>
                  <span className="meta">Edited {timeAgo(n.updatedAt)}</span>
                  <Icon name="chevronRight" size={18} />
                </button>
              </li>
            ))}
          </ul>
          <p>Open one to keep writing, or start a new page below.</p>
        </div>
      )}

      <label className="field">
        {existing.length ? "Name for a new note" : "Note name"}
        <input
          autoFocus={!existing.length && !adding}
          onFocus={(e) => e.currentTarget.select()}
          value={title}
          maxLength={120}
          enterKeyHint="done"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void create();
            }
          }}
        />
      </label>
    </Dialog>
  );
}
