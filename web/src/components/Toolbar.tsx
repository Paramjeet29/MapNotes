import { useEffect, useState } from "react";
import { cleanTitle } from "../lib/notes";
import { go } from "../lib/router";
import { Icon } from "./ui";

type Toggle = { label: string; present: boolean; visible: boolean; onToggle: () => void } | null;

export function Toolbar(props: {
  title: string;
  subtitle: string;
  onRename: (title: string) => void;
  onMark: () => void;
  onAddPlace: () => void;
  inner: Toggle;
  labels: Toggle;
  busy: string | null;
  onSvg: () => void;
  onPrint: () => void;
}) {
  const innerOn = !!props.inner?.visible;
  const labelsOn = !!props.labels && props.labels.present && props.labels.visible;
  return (
    <header className="toolbar">
      <button className="btn btn-quiet btn-icon toolbar-back" onClick={() => go("/")} aria-label="Back to My notes">
        <Icon name="back" size={22} />
      </button>
      {/* A label, so a tap anywhere on the name or the place line starts renaming. */}
      <label className="toolbar-title">
        <TitleField title={props.title} onRename={props.onRename} />
        <span className="toolbar-sub">{props.subtitle}</span>
      </label>

      <div className="toolbar-tools">
        {props.inner && (
          <button
            className="btn"
            aria-pressed={innerOn}
            onClick={props.inner.onToggle}
            title={`${props.inner.label} on or off`}
          >
            {/* On shows a tick, so on and off differ by shape as well as colour. */}
            <Icon name={innerOn ? "check" : "layers"} size={18} />
            {props.inner.label}
          </button>
        )}
        {props.labels && (
          <button
            className="btn"
            aria-pressed={labelsOn}
            onClick={props.labels.onToggle}
            disabled={props.busy === "labels"}
            // Hiding the names turns the page into a quiz.
            title={props.labels.visible ? "Hide names (quiz yourself)" : "Show names"}
          >
            <Icon name={labelsOn ? "check" : "text"} size={18} />
            {props.busy === "labels" ? "Adding names…" : props.labels.label}
          </button>
        )}
        {(props.inner || props.labels) && <span className="toolbar-sep" aria-hidden="true" />}

        <button
          className="btn tool-place"
          aria-label="Add a place"
          onClick={props.onAddPlace}
          disabled={props.busy === "add"}
          title="Add another place's outline to this page (India + Pakistan), or take one off"
        >
          <Icon name="plus" size={18} className="tool-icon" />
          <span className="tool-label">{props.busy === "add" ? "Adding…" : "Add a place"}</span>
        </button>
        <button className="btn tool-place" aria-label="Mark a place" onClick={props.onMark} title="Mark a city, mountain or any place on this map">
          <Icon name="pin" size={18} className="tool-icon" />
          <span className="tool-label">Mark a place</span>
        </button>

        <span className="toolbar-sep toolbar-end" aria-hidden="true" />
        <button className="btn tool-export" onClick={props.onSvg} aria-label="Download as SVG" title="Download as SVG (sharp at any size)">
          <Icon name="download" size={18} className="tool-icon" />
          <span className="tool-label">SVG</span>
        </button>
        <button className="btn tool-export" onClick={props.onPrint} aria-label="Print or save as PDF" title="Print, or save as PDF">
          <Icon name="printer" size={18} className="tool-icon" />
          <span className="tool-label">Print or PDF</span>
        </button>
      </div>
    </header>
  );
}

/**
 * The note's name, editable where it stands. It saves when the field loses focus or on
 * Enter; Escape or an empty name puts the old one back.
 */
function TitleField(props: { title: string; onRename: (title: string) => void }) {
  const [draft, setDraft] = useState(props.title);
  useEffect(() => setDraft(props.title), [props.title]);

  const commit = () => {
    const clean = cleanTitle(draft);
    if (clean && clean !== props.title) props.onRename(clean);
    else setDraft(props.title);
  };

  return (
    <input
      className="title-input"
      value={draft}
      maxLength={120}
      enterKeyHint="done"
      aria-label="Note name"
      title="Tap to rename"
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(props.title);
          // Let the field reset before blur saves it.
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}
