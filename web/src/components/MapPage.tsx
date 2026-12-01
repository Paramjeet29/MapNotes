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
import { DATA_VERSION } from "../lib/config";
import { downloadSvg, pageThumb, printPage } from "../lib/exporter";
import { labelElements, outlineElements } from "../lib/geo";
import {
  isMapElement,
  pageProjection,
  replaceMapElements,
  roleState,
  setRoleVisible,
} from "../lib/mapElements";
import { innerLinesName, labelPlaces, placeSubtitle, type Place, type PlaceType } from "../lib/places";
import { loadLivePage, loadThumb, savePage, saveThumb } from "../lib/storage";
import { scheduleSync } from "../lib/sync";
import { Toolbar } from "./Toolbar";
import { Sheet, toast } from "./ui";

type Meta = { id: string; name: string; type: PlaceType; parent: string | null };

type Ready = {
  meta: Meta;
  initial: ExcalidrawInitialDataState;
  isNew: boolean;
  dataVersion: string;
};

type Load = { status: "loading" } | { status: "error"; message: string } | ({ status: "ready" } & Ready);

/** Picks the saved page if there is one, else draws a fresh outline. */
export default function MapPage(props: { placeId: string; places: Place[] | null; placesError: boolean }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const loadedFor = useRef<string | null>(null);
  const place = props.places?.find((p) => p.id === props.placeId);

  useEffect(() => {
    // Opened once per place: the place list arriving later must not restart the editor.
    if (loadedFor.current === props.placeId) return;
    let live = true;
    (async () => {
      const saved = await loadLivePage(props.placeId);
      if (!live) return;
      if (saved) {
        loadedFor.current = props.placeId;
        const data = JSON.parse(saved.scene);
        setLoad({
          status: "ready",
          meta: {
            id: saved.placeId,
            name: saved.name,
            type: saved.type,
            parent: place?.parent ?? null,
          },
          initial: {
            elements: restoreElements(data.elements, null),
            appState: data.appState,
            files: data.files,
            scrollToContent: true,
          },
          isNew: false,
          dataVersion: saved.dataVersion,
        });
        return;
      }
      if (!props.places) {
        if (props.placesError) {
          setLoad({
            status: "error",
            message: "The place list didn't load. Connect to the internet once, then try again.",
          });
        }
        return; // wait for the list
      }
      if (!place) {
        setLoad({ status: "error", message: "We couldn't find that place. Go back and search for it again." });
        return;
      }
      try {
        const { elements } = await outlineElements(place);
        if (!live) return;
        loadedFor.current = props.placeId;
        setLoad({
          status: "ready",
          meta: { id: place.id, name: place.name, type: place.type, parent: place.parent },
          initial: { elements, scrollToContent: true },
          isNew: true,
          dataVersion: DATA_VERSION,
        });
      } catch {
        if (!live) return;
        setLoad({
          status: "error",
          message: navigator.onLine
            ? "This map didn't load. Please try again."
            : "This map isn't on this device yet. Connect to the internet once to open it; after that it works offline.",
        });
      }
    })();
    return () => {
      live = false;
    };
  }, [props.placeId, props.places, props.placesError, place]);

  useEffect(() => {
    if (load.status === "ready") document.title = `${load.meta.name} · Map Notes`;
  }, [load]);

  if (load.status === "loading") {
    return (
      <div className="center-msg">
        <div>Opening {place?.name ?? "the map"}…</div>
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
  const [outdated, setOutdated] = useState(props.dataVersion !== DATA_VERSION);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmUpdate, setConfirmUpdate] = useState(false);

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
    await savePage(meta, scene, { dataVersion: dataVersion.current });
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
    [flush, setUp],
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
    if (!props.place || !childPlaces.length) return;
    setBusy("labels");
    try {
      const proj = pageProjection(els) ?? (await outlineElements(props.place)).proj;
      const labels = await labelElements(meta.id, proj, childPlaces);
      if (!labels.length) {
        toast("The names didn't load. Check your connection and try again.");
        return;
      }
      if (labels.length < childPlaces.length) {
        toast(`Added ${labels.length} of ${childPlaces.length} names; the rest didn't load.`);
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
          ? await labelElements(meta.id, proj, childPlaces)
          : [];
      dataVersion.current = DATA_VERSION;
      apply(replaceMapElements(els, [...fresh, ...labels]));
      setOutdated(false);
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
    if (s) await downloadSvg(s, meta.name);
  };
  const onPrint = async () => {
    const s = scene();
    if (s) await printPage(s, meta.name);
  };

  const innerName = innerLinesName(meta);

  return (
    <div className="page">
      <Toolbar
        title={meta.name}
        subtitle={placeSubtitle({ type: meta.type, parent: props.place?.parent ?? meta.parent })}
        busy={busy}
        inner={
          innerName && roles.inner.present ? { label: innerName, ...roles.inner, onToggle: toggleInner } : null
        }
        labels={
          roles.label.present || childPlaces.length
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
          name={meta.name}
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
