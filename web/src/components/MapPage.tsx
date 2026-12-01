import {
  CaptureUpdateAction,
  Excalidraw,
  hashElementsVersion,
  restoreElements,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { downloadSvg, pageThumb, printPage } from "../lib/exporter";
import { labelElements, outlineElements, outlineFromFile, pinElements } from "../lib/geo";
import type { OnlinePlace } from "../lib/online";
import type { Projection } from "../lib/projection";
import {
  isMapElement,
  pageProjection,
  replaceMapElements,
  roleState,
  setRoleVisible,
} from "../lib/mapElements";
import { innerLinesName, labelPlaces, placeSubtitle, placeVersion, type Place, type PlaceType } from "../lib/places";
import { loadLivePage, loadThumb, renamePage, savePage, saveThumb } from "../lib/storage";
import { scheduleSync } from "../lib/sync";
import { MarkSheet } from "./MarkSheet";
import { Toolbar } from "./Toolbar";
import { Sheet, toast } from "./ui";

/** id is the note's; placeId, name, type and parent are the place it's drawn on. */
type Meta = { id: string; placeId: string; title: string; name: string; type: PlaceType; parent: string | null };

type Ready = {
  meta: Meta;
  initial: ExcalidrawInitialDataState;
  dataVersion: string;
  /** Save as soon as the page is drawn, without waiting for a stroke. */
  saveOnOpen?: boolean;
};

type Load = { status: "loading" } | { status: "error"; message: string } | ({ status: "ready" } & Ready);

/** Opens a note: its saved drawing, or for a new note, a fresh outline of its place. */
export default function MapPage(props: { id: string; places: Place[] | null; placesError: boolean }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const loadedFor = useRef<string | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const place = placeId ? props.places?.find((p) => p.id === placeId) : undefined;

  useEffect(() => {
    // Opened once per note: the place list arriving later must not restart the editor.
    if (loadedFor.current === props.id) return;
    let live = true;
    const fail = (message: string) => live && setLoad({ status: "error", message });
    (async () => {
      const saved = await loadLivePage(props.id);
      if (!live) return;
      if (!saved) {
        fail("This note isn't on this device. It may have been deleted.");
        return;
      }
      setPlaceId(saved.placeId);
      const place = props.places?.find((p) => p.id === saved.placeId);
      const meta: Meta = {
        id: saved.id,
        placeId: saved.placeId,
        title: saved.title,
        name: saved.name,
        type: saved.type,
        parent: place?.parent ?? null,
      };
      const data = JSON.parse(saved.scene);
      if (data.elements?.length) {
        loadedFor.current = props.id;
        setLoad({
          status: "ready",
          meta,
          initial: {
            elements: restoreElements(data.elements, null),
            appState: data.appState,
            files: data.files,
            scrollToContent: true,
          },
          dataVersion: saved.dataVersion,
        });
        return;
      }

      // A new note: nothing drawn yet, so draw its place's outline, plus any pins it was made with.
      // A place found online brings its own outline; a built-in one is read from its file.
      const ready = (elements: ExcalidrawElement[], proj: Projection, dataVersion: string) => {
        const pins = saved.pins?.length ? pinElements(proj, saved.pins).elements : [];
        loadedFor.current = props.id;
        setLoad({
          status: "ready",
          meta,
          initial: { elements: [...elements, ...pins], scrollToContent: true },
          dataVersion,
          // Online outlines and pins exist only on this device until the page is saved.
          saveOnOpen: !!saved.outline || pins.length > 0,
        });
      };
      if (saved.outline) {
        const { elements, proj } = outlineFromFile(saved.placeId, saved.outline);
        ready(elements, proj, saved.dataVersion);
        return;
      }
      if (!props.places) {
        if (props.placesError) fail("The place list didn't load. Connect to the internet once, then try again.");
        return; // wait for the list
      }
      if (!place) {
        fail(
          saved.type === "place"
            ? "This note's map hasn't reached this device yet. Open it once on the device where you made it, then try again."
            : "We couldn't find the place this note is on. Go back and search for it again.",
        );
        return;
      }
      try {
        const { elements, proj } = await outlineElements(place);
        if (!live) return;
        ready(elements, proj, placeVersion(place));
      } catch {
        fail(
          navigator.onLine
            ? "This map didn't load. Please try again."
            : "This map isn't on this device yet. Connect to the internet once to open it; after that it works offline.",
        );
      }
    })();
    return () => {
      live = false;
    };
  }, [props.id, props.places, props.placesError]);

  if (load.status === "loading") {
    return (
      <div className="center-msg">
        <div>Opening {place?.name ?? "your note"}…</div>
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <div className="center-msg">
        <div>
          <strong>Can't open this page</strong>
          <p>{load.message}</p>
          <a className="btn" href="#/">
            Back to My Notes
          </a>
        </div>
      </div>
    );
  }
  return <Editor key={load.meta.id} {...load} place={place} places={props.places} />;
}

type Scene = { elements: readonly ExcalidrawElement[]; appState: AppState; files: BinaryFiles };

function Editor(props: Ready & { place: Place | undefined; places: Place[] | null }) {
  const { meta } = props;
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const latest = useRef<Scene | null>(null);
  const lastHash = useRef<number | null>(null);
  const pending = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const thumbStale = useRef(false);
  const hasThumb = useRef(true);
  const dataVersion = useRef(props.dataVersion);

  const initialEls = props.initial.elements ?? [];
  const [roles, setRoles] = useState(() => ({
    inner: roleState(initialEls, "inner"),
    label: roleState(initialEls, "label"),
  }));
  // The page was drawn from older map data than its place has now (the place list may
  // arrive after the page opens, so this is worked out on every render).
  const [updatedOutline, setUpdatedOutline] = useState(false);
  const outdated = !updatedOutline && !!props.place && props.dataVersion < placeVersion(props.place);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [marking, setMarking] = useState(false);
  const savedOnOpen = useRef(false);
  const [title, setTitle] = useState(meta.title);

  useEffect(() => {
    document.title = `${title} · Map Notes`;
  }, [title]);

  useEffect(() => {
    loadThumb(meta.id).then((t) => (hasThumb.current = !!t));
  }, [meta.id]);

  // Once the scene is in: fit the whole place on screen and pick up the pen.
  // Excalidraw notices an Apple Pencil by itself; after that the pencil writes and a
  // finger pans and zooms. (Done on the first change with elements, because Excalidraw
  // loads initialData after the API is ready, and loading resets the tool.)
  const ready = useRef(false);
  const setUp = useCallback(
    (elements: readonly ExcalidrawElement[]) => {
      if (ready.current || !api || !elements.length) return;
      ready.current = true;
      requestAnimationFrame(() => {
        api.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.9, animate: false });
        api.setActiveTool({ type: "freedraw" });
      });
    },
    [api],
  );
  useEffect(() => {
    if (!api) return;
    const t = setTimeout(() => setUp(api.getSceneElements()), 400); // if no change event comes
    return () => clearTimeout(t);
  }, [api, setUp]);

  const makeThumb = useCallback(async () => {
    if (!thumbStale.current || !latest.current) return;
    thumbStale.current = false;
    const url = await pageThumb(latest.current).catch(() => null);
    if (url) {
      await saveThumb(meta.id, url);
      hasThumb.current = true;
    }
  }, [meta.id]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!pending.current || !latest.current) return;
    pending.current = false;
    const { elements, appState, files } = latest.current;
    const scene = serializeAsJSON(elements, appState, files, "local");
    await savePage(meta.id, scene, { dataVersion: dataVersion.current });
    thumbStale.current = true;
    scheduleSync();
    // The first save gets a thumbnail right away, so the page shows up properly in My Notes.
    if (!hasThumb.current) await makeThumb();
  }, [meta, makeThumb]);

  // Save when the app is put away or the page is left, so nothing is lost.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void flush().then(makeThumb);
    };
    const onPageHide = () => void flush();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      void flush().then(makeThumb);
    };
  }, [flush, makeThumb]);

  const onChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      latest.current = { elements, appState, files };
      setUp(elements);
      // Scrolling and zooming also call this; only changes to the drawing are saved.
      const h = hashElementsVersion(elements);
      if (lastHash.current === null || h === lastHash.current) {
        lastHash.current = h;
        // A page whose outline or pins exist only on this device is saved right away.
        if (props.saveOnOpen && !savedOnOpen.current && elements.length) {
          savedOnOpen.current = true;
          pending.current = true;
          clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void flush(), 300);
        }
        return;
      }
      lastHash.current = h;
      pending.current = true;
      setRoles((prev) => {
        const inner = roleState(elements, "inner");
        const label = roleState(elements, "label");
        const same =
          prev.inner.present === inner.present &&
          prev.inner.visible === inner.visible &&
          prev.label.present === label.present &&
          prev.label.visible === label.visible;
        return same ? prev : { inner, label };
      });
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 1500); // debounced auto-save
    },
    [flush, setUp, props.saveOnOpen],
  );

  const scene =(): Scene | null => {
    const a = apiRef.current;
    return a ? { elements: a.getSceneElements(), appState: a.getAppState(), files: a.getFiles() } : null;
  };

  const apply = (elements: ExcalidrawElement[]) =>
    apiRef.current?.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });

  const all = () => apiRef.current?.getSceneElementsIncludingDeleted() ?? [];

  const toggleInner = () => {
    const els = all();
    apply(setRoleVisible(els, "inner", !roleState(els, "inner").visible));
  };

  const childPlaces = props.place && props.places ? labelPlaces(props.places, props.place) : [];

  const toggleLabels = async () => {
    const els = all();
    const st = roleState(els, "label");
    if (st.present) {
      apply(setRoleVisible(els, "label", !st.visible));
      return;
    }
    if (!props.place || (!childPlaces.length && !props.place.hasNames)) return;
    setBusy("labels");
    try {
      const proj = pageProjection(els) ?? (await outlineElements(props.place)).proj;
      const { elements: labels, missing } = await labelElements(meta.id, proj, props.place, childPlaces);
      if (!labels.length) {
        toast("The names didn't load. Check your connection and try again.");
        return;
      }
      if (missing > 0) {
        toast(`Added ${labels.length} of ${labels.length + missing} names; the rest didn't load.`);
      }
      // Names sit above the map lines and below the notes.
      const cur = all();
      apply([...cur.filter(isMapElement), ...labels, ...cur.filter((e) => !isMapElement(e))]);
    } catch {
      toast("The names didn't load. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const updateOutline = async () => {
    if (!props.place) return;
    setBusy("outline");
    try {
      const { elements: fresh, proj } = await outlineElements(props.place);
      const els = all();
      const labels =
        roleState(els, "label").present && childPlaces.length
          ? (await labelElements(meta.id, proj, props.place, childPlaces)).elements
          : [];
      dataVersion.current = placeVersion(props.place);
      apply(replaceMapElements(els, [...fresh, ...labels]));
      setUpdatedOutline(true);
      toast("Outline updated. Your notes are where you left them.");
    } catch {
      toast("The new outline didn't load. Check your connection and try again.");
    } finally {
      setBusy(null);
      setConfirmUpdate(false);
    }
  };

  const onSvg = async () => {
    const s = scene();
    if (s) await downloadSvg(s, title);
  };
  const onPrint = async () => {
    const s = scene();
    if (s) await printPage(s, title);
  };

  const rename = async (next: string) => {
    // Save the drawing first, so the two writes can't cross.
    await flush();
    const page = await renamePage(meta.id, next);
    if (page) {
      setTitle(page.title);
      scheduleSync();
    }
  };

  /** Drops a dot and a name for a place found by search onto this page. */
  const markPlace = (p: OnlinePlace) => {
    setMarking(false);
    const proj = pageProjection(all());
    if (!proj) {
      toast("This page is too old to mark places on. Use Update outline first.");
      return;
    }
    const { elements, outside } = pinElements(proj, [{ name: p.name, lon: p.lon, lat: p.lat }]);
    if (outside.length) {
      toast(`${p.name} is outside this map.`);
      return;
    }
    apply([...all(), ...elements]);
    toast(`Marked ${p.name}. Move or erase it like anything you write.`);
  };

  const innerName = innerLinesName({ id: meta.placeId, type: meta.type, innerLabel: props.place?.innerLabel });
  const placeLine = placeSubtitle({
    type: meta.type,
    parent: props.place?.parent ?? meta.parent,
    kind: props.place?.kind,
  });

  return (
    <div className="page">
      <Toolbar
        title={title}
        // A note with its own name also says which place it's on.
        subtitle={
          // An online place's name already says where it is ("Amsterdam, North Holland, Netherlands").
          meta.type === "place" ? meta.name : title === meta.name ? placeLine : `${meta.name} · ${placeLine}`
        }
        onMark={() => setMarking(true)}
        onRename={(t) => void rename(t)}
        busy={busy}
        inner={
          innerName && roles.inner.present ? { label: innerName, ...roles.inner, onToggle: toggleInner } : null
        }
        labels={
          roles.label.present || childPlaces.length || props.place?.hasNames
            ? { label: "Names", ...roles.label, onToggle: () => void toggleLabels() }
            : null
        }
        onSvg={() => void onSvg()}
        onPrint={() => void onPrint()}
      />

      {outdated && props.place && (
        <div className="notice">
          <span>There's a newer outline for {meta.name}.</span>
          <button className="btn btn-sm" onClick={() => setConfirmUpdate(true)}>
            Update outline
          </button>
        </div>
      )}

      <div className="canvas">
        <Excalidraw
          initialData={props.initial}
          excalidrawAPI={(a) => {
            apiRef.current = a;
            setApi(a);
          }}
          onChange={onChange}
          name={title}
          UIOptions={{
            canvasActions: {
              // Loading another file or clearing the canvas would wipe the outline.
              loadScene: false,
              clearCanvas: false,
              export: false,
              saveToActiveFile: false,
              saveAsImage: false,
            },
          }}
        />
      </div>

      {marking && <MarkSheet onPick={markPlace} onCancel={() => setMarking(false)} />}

      {confirmUpdate && (
        <Sheet
          title="Update the outline?"
          confirmLabel="Update outline"
          busy={busy === "outline"}
          onConfirm={() => void updateOutline()}
          onCancel={() => setConfirmUpdate(false)}
        >
          <p>
            The borders are redrawn from the newer map data. Your notes stay where they are, but a border may move
            slightly, so check anything you wrote right on a line.
          </p>
        </Sheet>
      )}
    </div>
  );
}
