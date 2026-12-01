import { useEffect } from "react";
import type { PlaceChoice } from "../lib/choices";
import type { Place } from "../lib/places";
import { PlacePicker } from "./PlacePicker";

/** "Add a place" on a page: another place's outline joins this one, at the same scale. */
export function AddPlaceSheet(props: {
  places: Place[] | null;
  exclude: string[];
  onPick: (c: PlaceChoice) => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onCancel]);

  return (
    <div className="sheet-backdrop" onClick={props.onCancel}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="add-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="add-title">Add a place</h2>
        <p>Its outline joins this page at the same scale. Everything you've written stays where it is.</p>
        <PlacePicker places={props.places} exclude={props.exclude} onPick={props.onPick} />
        <div className="sheet-actions">
          <button className="btn" onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
