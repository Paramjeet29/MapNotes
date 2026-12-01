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
  return (
    <header className="toolbar">
      <button className="btn btn-quiet btn-sm" onClick={() => go("/")} aria-label="Back to My Notes">
        <Icon name="back" />
        <span className="label">My Notes</span>
      </button>
      <div className="toolbar-title">
        <TitleField title={props.title} onRename={props.onRename} />
        <span>{props.subtitle}</span>
      </div>

      <div className="toolbar-group">
        {props.inner && (
          <button
            className="btn btn-sm"
            aria-pressed={props.inner.visible}
            onClick={props.inner.onToggle}
            title={`${props.inner.label} on or off`}
          >
            <Icon name="layers" />
            <span className="label">{props.inner.label}</span>
          </button>
        )}
        {props.labels && (
          <button
            className="btn btn-sm"
            aria-pressed={props.labels.present && props.labels.visible}
            onClick={props.labels.onToggle}
            disabled={props.busy === "labels"}
            // Hiding the names turns the page into a quiz.
            title={props.labels.visible ? "Hide names (quiz yourself)" : "Show names"}
          >
            <Icon name="tag" />
            <span className="label">{props.busy === "labels" ? "Adding names…" : props.labels.label}</span>
          </button>
        )}
      </div>

      <span className="toolbar-sep" />

      <div className="toolbar-group">
        <button
          className="btn btn-sm"
          onClick={props.onAddPlace}
          disabled={props.busy === "add"}
          aria-label="Add a place"
          title="Add another place's outline to this page (India + Pakistan)"
        >
          <Icon name="plus" />
          <span className="label label-extra">{props.busy === "add" ? "Adding…" : "Add a place"}</span>
        </button>
        <button
          className="btn btn-sm"
          onClick={props.onMark}
          aria-label="Mark a place"
          title="Mark a city, mountain or any place on this map"
        >
          <Icon name="pin" />
          <span className="label label-extra">Mark a place</span>
        </button>
        <button className="btn btn-sm" onClick={props.onSvg} aria-label="Download as SVG" title="Download as SVG (sharp at any size)">
          <Icon name="download" />
          <span className="label label-extra">SVG</span>
        </button>
        <button className="btn btn-sm" onClick={props.onPrint} aria-label="Print or save as PDF" title="Print, or save as PDF">
          <Icon name="printer" />
          <span className="label label-extra">Print / PDF</span>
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
