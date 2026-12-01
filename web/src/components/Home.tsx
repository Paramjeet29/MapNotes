import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Account } from "../lib/auth";
import { exportBackup, importBackup } from "../lib/backup";
import type { Place } from "../lib/places";
import { go, timeAgo } from "../lib/router";
import { listPages, onPagesChanged, type PageIndexItem } from "../lib/storage";
import { scheduleSync, syncNow, type SyncStatus } from "../lib/sync";
import type { OnlinePlace } from "../lib/online";
import { OnlineNoteSheet, PickNoteSheet } from "./NoteSheets";
import { NotesGrid } from "./NotesGrid";
import { SearchBox } from "./SearchBox";
import { Icon, Sheet, toast, useDismiss } from "./ui";

export function Home(props: {
  places: Place[] | null;
  placesError: boolean;
  account: Account | null;
  sync: SyncStatus;
  onSignOut: () => Promise<void>;
  unsynced: () => Promise<number>;
}) {
  const [pages, setPages] = useState<PageIndexItem[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOut, setSignOut] = useState<{ unsynced: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Place | null>(null);
  const [pickedOnline, setPickedOnline] = useState<OnlinePlace | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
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
    for (const p of pages) m.set(p.placeId, (m.get(p.placeId) ?? 0) + 1);
    return m;
  }, [pages]);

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

  return (
    <div className="home">
      <header className="topbar">
        <div className="wordmark">
          <img src="/icons/icon-192.png" alt="" />
          Map Notes
        </div>
        <div className="topbar-actions">
          {props.account && <SyncLabel status={props.sync} />}
          {!props.account && (
            <button className="btn btn-primary btn-sm" onClick={() => go("/login")}>
              Sign in to sync
            </button>
          )}
          <div className="menu-wrap" ref={menuRef}>
            <button
              className="btn btn-sm btn-icon"
              aria-label="Account and backup"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Icon name={props.account ? "user" : "more"} />
            </button>
            {menuOpen && (
              <div className="menu" role="menu">
                {props.account && <div className="menu-label">Signed in as {props.account.email}</div>}
                {props.account && (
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
                  <Icon name="download" /> Back up all notes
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
                {props.account ? (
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

      <section className="hero">
        <h1>Which place are you studying?</h1>
        <p>Pick any place: the world, a continent, a country, a state, a city. Its outline opens as a page you can write on.</p>
        <SearchBox places={props.places} error={props.placesError} noteCounts={noteCounts}
          onPick={setPicked}
          onPickOnline={setPickedOnline}
        />
      </section>

      <NotesGrid pages={pages} places={placeById} signedIn={!!props.account} />

      {/* Nepal's provinces are CC BY: the credit has to be visible. */}
      <footer className="credits">
        Maps show India's official boundaries. Map data: Natural Earth; Indian states and districts:
        INDIAN-SHAPEFILES; Nepal and Bangladesh: geoBoundaries (www.geoboundaries.org). Places found
        online: Geoapify, © OpenStreetMap contributors.
      </footer>

      {picked && (
        <PickNoteSheet
          place={picked}
          notes={pages.filter((p) => p.placeId === picked.id)}
          onClose={() => setPicked(null)}
        />
      )}

      {pickedOnline && (
        <OnlineNoteSheet
          place={pickedOnline}
          notes={pages.filter((p) => p.placeId === pickedOnline.key)}
          places={props.places}
          onClose={() => setPickedOnline(null)}
        />
      )}

      {signOut && (
        <Sheet
          title="Sign out?"
          confirmLabel="Sign out"
          danger
          busy={busy}
          onConfirm={doSignOut}
          onCancel={() => setSignOut(null)}
        >
          <p>Notes will be removed from this device so the next person can't see them. They stay in your account.</p>
          {signOut.unsynced > 0 && (
            <p>
              <strong>
                {signOut.unsynced} {signOut.unsynced === 1 ? "page hasn't" : "pages haven't"} synced yet
              </strong>{" "}
              and will be lost. Connect to the internet and wait for them to sync, or back up first.
            </p>
          )}
        </Sheet>
      )}
    </div>
  );
}

function SyncLabel({ status }: { status: SyncStatus }) {
  const text =
    status.state === "syncing" ? "Syncing…"
    : status.state === "offline" ? "Offline: saving on this device"
    : status.state === "signed-out" ? "Sign in again to sync"
    : status.state === "error" ? status.message
    : status.state === "idle" && status.lastSync ? `Synced ${timeAgo(status.lastSync)}`
    : "Synced";
  const tone = status.state === "idle" ? "dot-ok" : status.state === "syncing" ? "" : "dot-wait";
  if (status.state === "signed-out") {
    return (
      <button className="btn btn-sm" onClick={() => go("/login")}>
        {text}
      </button>
    );
  }
  return (
    <span className="sync" title={text}>
      {tone && <span className={`dot ${tone}`} />}
      <span style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {text}
      </span>
    </span>
  );
}
