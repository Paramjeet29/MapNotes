import { useState } from "react";
import type { PlaceChoice } from "../lib/choices";
import type { Place } from "../lib/places";
import { PlacePicker } from "./PlacePicker";
import { Dialog, Icon } from "./ui";

export type PagePlaceRow = { id: string; name: string; kind: string };

/**
 * "Add a place" on a page: another place's outline joins this one, at the same scale.
 * The places already on the page are listed too, and any but the last can be taken off.
 */
export function AddPlaceSheet(props: {
  places: Place[] | null;
  onPage: PagePlaceRow[];
  onPick: (c: PlaceChoice) => void;
  onRemove: (row: PagePlaceRow) => void;
  onCancel: () => void;
}) {
  const [chosen, setChosen] = useState<PlaceChoice | null>(null);

  return (
    <Dialog
      title="Add a place"
      closeButton
      onClose={props.onCancel}
      actions={
        <>
          <button className="btn" onClick={props.onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!chosen} onClick={() => chosen && props.onPick(chosen)}>
            {chosen ? `Add ${chosen.place.name}` : "Add the place"}
          </button>
        </>
      }
    >
      <p>Its outline joins this page at the same scale. Everything you've written stays where it is.</p>
      <PlacePicker
        places={props.places}
        exclude={props.onPage.map((r) => r.id)}
        selected={chosen}
        onPick={setChosen}
      />

      {props.onPage.length > 1 && (
        <div className="sheet-section">
          <h3>Places on this page</h3>
          <ul className="row-list">
            {props.onPage.map((r) => (
              <li key={r.id} className="row">
                <span className="row-text">
                  <strong>{r.name}</strong>
                  <span>{r.kind}</span>
                </span>
                <button
                  className="btn btn-quiet btn-icon"
                  aria-label={`Remove ${r.name} from this page`}
                  title="Remove from this page"
                  onClick={() => props.onRemove(r)}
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
