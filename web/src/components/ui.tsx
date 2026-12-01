import { useEffect, useId, useState, type ReactNode } from "react";

// ---------- icons (stroke icons, 20px, inherit the text colour) ----------

const PATHS = {
  back: "M15 18l-6-6 6-6",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-4-4",
  layers: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5",
  // The names toggle: a letter T, for the place names written on the map.
  text: "M4 7V5h16v2M12 5v14M9 19h6",
  check: "M5 12l5 5 9-10",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  printer: "M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v6H7z",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  map: "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14",
  mapOff: "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM4 4l16 16",
  upload: "M12 20V9M7 14l5-5 5 5M5 4h14",
  signOut: "M10 5H5v14h5M14 8l4 4-4 4M18 12H9",
  pencil: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  pin: "M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
  alert: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v6M12 16.5v.5",
  chevronDown: "M6 9l6 6 6-6",
  chevronRight: "M9 6l6 6-6 6",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3 : name === "check" ? 2 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

// ---------- dialogs ----------

/**
 * The base of every sheet: a title, what's inside, and the actions at the bottom right.
 * Escape or a tap outside closes it. In iPad portrait it slides up from the bottom (styles.css).
 */
export function Dialog(props: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
  onClose: () => void;
  /** A close button beside the title, for sheets that are more than a question. */
  closeButton?: boolean;
  wide?: boolean;
  /** "alertdialog" for a question about something that can't be undone. */
  role?: "dialog" | "alertdialog";
}) {
  const titleId = useId();
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section
        className={props.wide ? "sheet sheet-wide" : "sheet"}
        role={props.role ?? "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <h2 id={titleId}>{props.title}</h2>
          {props.closeButton && (
            <button className="btn btn-quiet btn-icon" aria-label="Close" onClick={onClose}>
              <Icon name="close" />
            </button>
          )}
        </div>
        {props.children}
        <div className="sheet-actions">{props.actions}</div>
      </section>
    </div>
  );
}

// ---------- confirm sheet: Cancel, then the action, at the bottom right ----------

export function Sheet(props: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  /** False when the sheet has a text field that should get the focus instead. */
  focusConfirm?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      title={props.title}
      onClose={props.onCancel}
      role={props.danger ? "alertdialog" : "dialog"}
      actions={
        <>
          <button className="btn" onClick={props.onCancel} disabled={props.busy}>
            Cancel
          </button>
          <button
            className={`btn ${props.danger ? "btn-danger" : "btn-primary"}`}
            onClick={props.onConfirm}
            disabled={props.busy}
            autoFocus={props.focusConfirm !== false}
          >
            {props.confirmLabel}
          </button>
        </>
      }
    >
      {props.children}
    </Dialog>
  );
}

// ---------- toasts ----------

const TOAST = "mapnotes:toast";

export function toast(message: string) {
  window.dispatchEvent(new CustomEvent(TOAST, { detail: message }));
}

export function Toasts() {
  const [items, setItems] = useState<{ id: number; message: string }[]>([]);
  useEffect(() => {
    let n = 0;
    const on = (e: Event) => {
      const id = ++n;
      setItems((list) => [...list.slice(-2), { id, message: (e as CustomEvent<string>).detail }]);
      setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 5000);
    };
    window.addEventListener(TOAST, on);
    return () => window.removeEventListener(TOAST, on);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="toast">
          {t.message}
        </div>
      ))}
    </div>
  );
}

/** Closes a popup menu on outside click or Escape. */
export function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

// ---------- in place of a page: loading and errors ----------

/** While a page loads: an outline being traced, and what's happening. */
export function Loading({ text }: { text: string }) {
  return (
    <div className="center-msg">
      <div className="panel panel-loading" role="status">
        <svg width="64" height="44" viewBox="0 0 64 44" aria-hidden="true">
          <path
            className="trace"
            d="M8 22L22 8L40 10L56 20L52 36L30 40L14 34Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
        <p>{text}</p>
      </div>
    </div>
  );
}

/** When a page can't open: what happened and what to do, with the way back. */
export function ErrorPanel(props: { title: string; message: string; children: ReactNode; offline?: boolean }) {
  return (
    <div className="center-msg">
      <div className="panel" role="alert">
        <Icon name={props.offline ? "mapOff" : "alert"} size={40} />
        <h2>{props.title}</h2>
        <p>{props.message}</p>
        <div className="panel-actions">{props.children}</div>
      </div>
    </div>
  );
}
