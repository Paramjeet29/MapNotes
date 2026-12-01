import { go } from "../lib/router";
import { Icon } from "./ui";

type Toggle = { label: string; present: boolean; visible: boolean; onToggle: () => void } | null;

export function Toolbar(props: {
  title: string;
  subtitle: string;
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
        <h1>{props.title}</h1>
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
        <button className="btn btn-sm" onClick={props.onSvg} title="Download as SVG (sharp at any size)">
          <Icon name="download" />
          <span className="label">SVG</span>
        </button>
        <button className="btn btn-sm" onClick={props.onPrint} title="Print, or save as PDF">
          <Icon name="printer" />
          <span className="label">Print / PDF</span>
        </button>
      </div>
    </header>
  );
}
