import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Account } from "../lib/auth";
import { exportBackup, importBackup } from "../lib/backup";
import type { PlaceChoice } from "../lib/choices";
import type { Place } from "../lib/places";
import { go, timeAgo } from "../lib/router";
import { listPages, onPagesChanged, type PageIndexItem } from "../lib/storage";
import { scheduleSync, syncNow, type SyncStatus } from "../lib/sync";
import { NewNoteSheet } from "./NoteSheets";
import { NotesGrid } from "./NotesGrid";
import { SearchBox } from "./SearchBox";
import { Icon, Sheet, toast, useDismiss } from "./ui";

/** Places offered on an empty My Notes, to start from with one tap. */
const STARTERS: [name: string, type: Place["type"]][] = [
  ["Rajasthan", "state"],
  ["India", "country"],
  ["Jaipur", "district"],
];

export function Home(props: {
  places: Place[] | null;
  placesError: boolean;
  account: Account | null;
  sync: SyncStatus;
  onSignOut: () => Promise<void>;
  unsynced: () => Promise<number>;
}) {
  // null until the list is read from the device, so the first paint shows a loading grid.
  const [pages, setPages] = useState<PageIndexItem[] | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOut, setSignOut] = useState<{ unsynced: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<PlaceChoice | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, closeMenu, menuRef);

  useEffect(() => {
    document.title = "Map Notes";
    const load = () => listPages().then(setPages);
    load();
    return onPagesChanged(load);
  }, []);

  const placeById = useMemo(() => new Map((props.places ?? []).map((p) => [p.id, p])), [props.places]);
  const noteCounts = useMemo(() => {
    const m = new Map<string, number>();
    // A page with several places counts for each of them.
    for (const p of pages ?? []) for (const id of p.places ?? [p.placeId]) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [pages]);
  const starters = useMemo(
    () => STARTERS.flatMap(([name, type]) => props.places?.find((p) => p.name === name && p.type === type) ?? []),
    [props.places],
  );

  const backup = async () => {
    closeMenu();
    const n = await exportBackup();
    toast(n ? `Backed up ${n} ${n === 1 ? "page" : "pages"}.` : "There are no pages to back up yet.");
  };

  const restore = async (file: File) => {
    try {
      const { restored, skipped } = await importBackup(file);
      scheduleSync(0);
      toast(
        restored
          ? `Restored ${restored} ${restored === 1 ? "page" : "pages"}.` +
              (skipped ? ` ${skipped} were already up to date.` : "")
          : "Nothing to restore: every page here is already as new as the backup.",
      );
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const askSignOut = async () => {
    closeMenu();
    setSignOut({ unsynced: await props.unsynced() });
  };

  const doSignOut = async () => {
    setBusy(true);
    try {
      await props.onSignOut();
      setSignOut(null);
      toast("Signed out. Notes were removed from this device.");
    } finally {
      setBusy(false);
    }
  };

  const startNew = () => {
    window.scrollTo({ top: 0 });
    searchRef.current?.focus();
  };

  const who = props.account;
  const initial = (who?.name || who?.email || "?").trim().charAt(0).toUpperCase();

  return (
    <div className="home">
      <header className="topbar">
        <p className="wordmark">Map Notes</p>
        <div className="topbar-actions">
          {who && <SyncLabel status={props.sync} />}
          {!who && (
            <button className="btn" onClick={() => go("/login")}>
              Sign in to sync
            </button>
          )}
          <div className="menu-wrap" ref={menuRef}>
            {who ? (
              <button
                className="btn account-btn"
                aria-label={`Account: ${who.name || who.email}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
              >
                <span className="avatar" aria-hidden="true">
                  {initial}
                </span>
                <span className="account-name" aria-hidden="true">
                  {who.name || who.email}
                </span>
                <Icon name="chevronDown" size={16} className="chevron" />
              </button>
            ) : (
              <button
                className="btn btn-icon"
                aria-label="Backup and sign in"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
              >
                <Icon name="more" />
              </button>
            )}
            {menuOpen && (
              <div className="menu" role="menu" aria-label="Account">
                {who && (
                  <div className="menu-who">
                    <strong>{who.name || "Signed in"}</strong>
                    <span>{who.email}</span>
                  </div>
                )}
                {who && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      void syncNow();
                    }}
                  >
                    <Icon name="refresh" /> Sync now
                  </button>
                )}
                <button role="menuitem" onClick={backup}>
                  <Icon name="download" /> Save a backup of all notes
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    closeMenu();
                    fileRef.current?.click();
                  }}
                >
                  <Icon name="upload" /> Restore from a backup
                </button>
                <hr />
                {who ? (
                  <button role="menuitem" onClick={askSignOut}>
                    <Icon name="signOut" /> Sign out
                  </button>
                ) : (
                  <button
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      go("/login");
                    }}
                  >
                    <Icon name="user" /> Sign in to sync
                  </button>
                )}
              </div>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void restore(f);
            }}
          />
        </div>
      </header>

      <main className="home-main">
        <SearchBox
          inputRef={searchRef}
          places={props.places}
          error={props.placesError}
          noteCounts={noteCounts}
          onPick={(place) => setPicked({ kind: "built-in", place })}
          onPickOnline={(place) => setPicked({ kind: "online", place })}
        />

        <NotesGrid
          pages={pages}
          places={placeById}
          signedIn={!!who}
          starters={starters}
          onStart={(place) => setPicked({ kind: "built-in", place })}
          onNew={startNew}
        />
      </main>

      {/* Nepal's provinces are CC BY: the credit has to be visible, not behind a link. */}
      <footer className="credits">
        Maps show India's official boundaries. Map data: Natural Earth; Indian states and districts:
        INDIAN-SHAPEFILES; Nepal and Bangladesh: geoBoundaries (www.geoboundaries.org). Places found
        online: Geoapify, © OpenStreetMap contributors.
      </footer>

      {picked && (
        <NewNoteSheet first={picked} pages={pages ?? []} places={props.places} onClose={() => setPicked(null)} />
      )}

      {signOut && (
        <Sheet
          title="Sign out?"
          confirmLabel={signOut.unsynced > 0 ? "Sign out anyway" : "Sign out"}
          danger
          busy={busy}
          onConfirm={doSignOut}
          onCancel={() => setSignOut(null)}
        >
          <p>
            Your notes are removed from this device so the next person can't see them. They stay in your account,
            and come back when you sign in again.
          </p>
          {signOut.unsynced > 0 && (
            <div className="sheet-warn" role="status">
              <Icon name="alert" />
              <p>
                {signOut.unsynced} {signOut.unsynced === 1 ? "note hasn't" : "notes haven't"} reached your account
                yet. Connect to the internet and wait for them to sync, or save a backup first, or they will be lost.
              </p>
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
}

/** The sync state in words, with a mark that differs by shape as well as colour. */
function SyncLabel({ status }: { status: SyncStatus }) {
  const text =
    status.state === "syncing" ? "Syncing…"
    : status.state === "offline" ? "Offline: saving on this device"
    : status.state === "signed-out" ? "Sign in again to sync"
    : status.state === "error" ? status.message
    : status.state === "idle" && status.lastSync ? `Synced ${timeAgo(status.lastSync)}`
    : "Synced";
  if (status.state === "signed-out") {
    return (
      <button className="btn sync sync-error" onClick={() => go("/login")}>
        <svg width="12" height="12" aria-hidden="true">
          <path d="M6 1L11 10H1Z" fill="currentColor" />
        </svg>
        {text}
      </button>
    );
  }
  const tone =
    status.state === "idle" ? "sync-ok"
    : status.state === "syncing" ? "sync-busy"
    : status.state === "error" ? "sync-error"
    : "";
  return (
    <span className={`sync ${tone}`} title={text}>
      <svg width="12" height="12" aria-hidden="true">
        {status.state === "idle" ? (
          <circle cx="6" cy="6" r="5" fill="currentColor" />
        ) : status.state === "error" ? (
          <path d="M6 1L11 10H1Z" fill="currentColor" />
        ) : (
          <circle
            cx="6"
            cy="6"
            r="4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray={status.state === "syncing" ? "7 3" : undefined}
          />
        )}
      </svg>
      <span className="sync-text">{text}</span>
    </span>
  );
}
