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
import { choiceId, joinNames, resolveChoice, type PlaceChoice } from "../lib/choices";
import { downloadSvg, pageThumb, printPage } from "../lib/exporter";
import { labelElements, outlineElements, outlineFromFile, outlineFromParts, pinElements, type DrawPart } from "../lib/geo";
import type { OnlinePlace } from "../lib/online";
import { OnlineError } from "../lib/online";
import { fetchPlaceFile } from "../lib/placeFile";
import type { Projection } from "../lib/projection";
import {
  isMapElement,
  mapData,
  pagePins,
  pageProjection,
  removePin,
  removePlaceParts,
  replaceMapElements,
  roleState,
  setRoleVisible,
  swapLabels,
  type PinMark,
} from "../lib/mapElements";
import { innerLinesName, labelPlaces, placeKind, placeVersion, type Place, type PlaceType } from "../lib/places";
import { nameWithout } from "../lib/notes";
import {
  addPlacesToPage,
  loadLivePage,
  loadThumb,
  removePlaceFromPage,
  renamePage,
  savePage,
  saveThumb,
} from "../lib/storage";
import { scheduleSync } from "../lib/sync";
import { AddPlaceSheet, type PagePlaceRow } from "./AddPlaceSheet";
import { MarkSheet } from "./MarkSheet";
import { Toolbar } from "./Toolbar";
import { ErrorPanel, Icon, Loading, Sheet, toast } from "./ui";

/**
 * id is the note's; placeId, name, type and parent are the place it's drawn on (the main one).
 * places: every place on the page, the main one first.
 */
type Meta = {
  id: string;
  placeId: string;
  places: string[];
  title: string;
  name: string;
  type: PlaceType;
  parent: string | null;
};

type Ready = {
  meta: Meta;
  initial: ExcalidrawInitialDataState;
  dataVersion: string;
  /** Save as soon as the page is drawn, without waiting for a stroke. */
  saveOnOpen?: boolean;
};

type Load = { status: "loading" } | { status: "error"; message: string } | ({ status: "ready" } & Ready);

const newest = (versions: string[]) => versions.sort().at(-1)!;

/** Opens a note: its saved drawing, or for a new note, a fresh outline of its place (or places). */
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
    const offline = () =>
      fail(
        navigator.onLine
          ? "This map didn't load. Please try again."
          : "This map isn't on this device yet. Connect to the internet once to open it; after that it works offline.",
      );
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
        places: saved.places?.length ? saved.places : [saved.placeId],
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

      // A new note: nothing drawn yet, so draw its place's outline (or several places', together),
      // plus any pins it was made with. Online places bring their own outline; built-in ones are
      // read from their files.
      const ready = (elements: ExcalidrawElement[], proj: Projection, dataVersion: string) => {
        const pins = saved.pins?.length ? pinElements(proj, saved.pins).elements : [];
        loadedFor.current = props.id;
        setLoad({
          status: "ready",
          meta,
          initial: { elements: [...elements, ...pins], scrollToContent: true },
          dataVersion,
          // Online outlines, combined pages and pins exist only on this device until saved.
          saveOnOpen: !!saved.outline || !!saved.parts?.length || pins.length > 0,
        });
      };
      if (saved.parts?.length) {
        try {
          const parts: DrawPart[] = await Promise.all(
            saved.parts.map(async (p) => ({
              placeId: p.placeId,
              fc: p.outline ?? (await fetchPlaceFile(p.file!)),
              region: p.type === "region" ? p.placeId : null,
            })),
          );
          if (!live) return;
          const { elements, proj } = outlineFromParts(parts);
          ready(elements, proj, saved.dataVersion);
        } catch {
          offline();
        }
        return;
      }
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
        offline();
      }
    })();
    return () => {
      live = false;
    };
  }, [props.id, props.places, props.placesError]);

  if (load.status === "loading") {
    return <Loading text={`Opening ${place?.name ?? "your note"}…`} />;
  }
  if (load.status === "error") {
    const offline = !navigator.onLine;
    return (
      <ErrorPanel
        title={offline ? "This map isn't on this device yet" : "This page didn't open"}
        message={load.message}
        offline={offline}
      >
        <a className="btn" href="#/">
          Back to My notes
        </a>
        {/* Starting over reads the note and its map again, now the connection may be back. */}
        <button className="btn btn-primary" onClick={() => window.location.reload()}>
          Try again
        </button>
      </ErrorPanel>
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
  const [pageVersion, setPageVersion] = useState(props.dataVersion);
  const setVersion = (v: string) => {
    dataVersion.current = v;
    setPageVersion(v);
  };

  const initialEls = props.initial.elements ?? [];
  const [roles, setRoles] = useState(() => ({
    inner: roleState(initialEls, "inner"),
    label: roleState(initialEls, "label"),
  }));
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [marking, setMarking] = useState(false);
  const [adding, setAdding] = useState(false);
  const savedOnOpen = useRef(false);
  const [title, setTitle] = useState(meta.title);
  const [name, setName] = useState(meta.name);
  const [pageIds, setPageIds] = useState(meta.places);
  const [noticeHidden, setNoticeHidden] = useState(false);
  // Taking a place or a mark off asks first; Cancel goes back to the sheet it came from.
  const [removing, setRemoving] = useState<{ kind: "place"; row: PagePlaceRow } | { kind: "pin"; mark: PinMark } | null>(
    null,
  );
  const [marks, setMarks] = useState<PinMark[]>([]);

  // The built-in places on this page (online ones have no entry in the place list).
  const pagePlaces = pageIds.flatMap((id) => props.places?.find((p) => p.id === id) ?? []);
  const all = () => apiRef.current?.getSceneElementsIncludingDeleted() ?? [];
  const childrenOf = (p: Place) => (props.places ? labelPlaces(props.places, p) : []);
  const nameSources = pagePlaces.filter((p) => childrenOf(p).length > 0 || p.hasNames);

  // Drawn from older map data than one of its places has now (the place list may arrive
  // after the page opens, so this is worked out on every render).
  const outdated = pagePlaces.some((p) => pageVersion < placeVersion(p));

  useEffect(() => {
    document.title = `${title} · Map Notes`;
  }, [title]);

  useEffect(() => {
    loadThumb(meta.id).then((t) => (hasThumb.current = !!t));
  }, [meta.id]);

  // Once the scene is in: fit the whole page on screen and pick up the pen.
  // Excalidraw notices an Apple Pencil by itself; after that the pencil writes and a
  // finger pans and zooms. (Done on the first change with elements, because Excalidraw
  // loads initialData after the API is ready, and loading resets the tool.)
  const ready = useRef(false);
  const fit = useCallback(
    (a: ExcalidrawImperativeAPI) =>
      a.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.9, animate: false }),
    [],
  );
  const setUp = useCallback(
    (elements: readonly ExcalidrawElement[]) => {
      if (ready.current || !api || !elements.length) return;
      ready.current = true;
      requestAnimationFrame(() => {
        fit(api);
        api.setActiveTool({ type: "freedraw" });
      });
    },
    [api, fit],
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

  const scene = (): Scene | null => {
    const a = apiRef.current;
    return a ? { elements: a.getSceneElements(), appState: a.getAppState(), files: a.getFiles() } : null;
  };

  const apply = (elements: ExcalidrawElement[]) =>
    apiRef.current?.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });

  /** Map parts go under the notes: new map parts are slotted in after the existing ones. */
  const withMapParts = (els: readonly ExcalidrawElement[], added: ExcalidrawElement[]) => [
    ...els.filter(isMapElement),
    ...added,
    ...els.filter((e) => !isMapElement(e)),
  ];

  const toggleInner = () => {
    const els = all();
    apply(setRoleVisible(els, "inner", !roleState(els, "inner").visible));
  };

  /** Names for every built-in place on the page that has them. */
  const namesFor = async (proj: Projection, sources: Place[]) => {
    let missing = 0;
    const elements: ExcalidrawElement[] = [];
    for (const p of sources) {
      const r = await labelElements(meta.id, proj, p, childrenOf(p));
      elements.push(...r.elements);
      missing += r.missing;
    }
    return { elements, missing };
  };

  const toggleLabels = async () => {
    const els = all();
    const st = roleState(els, "label");
    if (st.present) {
      apply(setRoleVisible(els, "label", !st.visible));
      return;
    }
    if (!nameSources.length) return;
    setBusy("labels");
    try {
      const proj = pageProjection(els) ?? (props.place ? (await outlineElements(props.place)).proj : null);
      if (!proj) return;
      const { elements: labels, missing } = await namesFor(proj, nameSources);
      if (!labels.length) {
        toast("The names didn't load. Check your connection and try again.");
        return;
      }
      if (missing > 0) {
        toast(`Added ${labels.length} of ${labels.length + missing} names; the rest didn't load.`);
      }
      // Names sit above the map lines and below the notes.
      apply(withMapParts(all(), labels));
    } catch {
      toast("The names didn't load. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  /**
   * Redraws the built-in places' borders from the newer map data at the page's own scale, so
   * notes stay where they are. Online places' outlines have no newer version and are kept.
   */
  const updateOutline = async () => {
    if (!pagePlaces.length) return;
    setBusy("outline");
    try {
      const els = all();
      const parts = await Promise.all(
        pagePlaces.map(async (p) => ({ placeId: p.id, fc: await fetchPlaceFile(p.file), region: p.type === "region" ? p.id : null })),
      );
      const { elements: fresh, proj } = outlineFromParts(parts, pageProjection(els));
      const labels = roleState(els, "label").present && nameSources.length ? (await namesFor(proj, nameSources)).elements : [];
      const builtIn = new Set(pagePlaces.map((p) => p.id));
      const keep = (el: ExcalidrawElement) => {
        const d = mapData(el);
        return !!d && d.mapRole !== "label" && !builtIn.has(d.placeId);
      };
      setVersion(newest(pagePlaces.map(placeVersion)));
      apply(replaceMapElements(els, [...fresh, ...labels], keep));
      toast("Outline updated. Your notes are where you left them.");
    } catch {
      toast("The new outline didn't load. Check your connection and try again.");
    } finally {
      setBusy(null);
      setConfirmUpdate(false);
    }
  };

  /**
   * Adds another place's outline at this page's scale, so everything already written stays put;
   * the page just grows. A single spot (a peak, a monument) is marked with a pin instead.
   */
  const addPlace = async (choice: PlaceChoice) => {
    setAdding(false);
    const id = choiceId(choice);
    if (pageIds.includes(id)) {
      toast(`${choice.place.name} is already on this page.`);
      return;
    }
    const proj = pageProjection(all());
    if (!proj) {
      toast("This page is too old to add places to. Use Update outline first.");
      return;
    }
    setBusy("add");
    try {
      const r = await resolveChoice(choice);
      if (r.kind === "pin") {
        // A single spot: marked with a pin, and the page grows to show it.
        apply([...all(), ...pinElements(proj, [r.pin], Infinity).elements]);
        requestAnimationFrame(() => apiRef.current && fit(apiRef.current));
        toast(`Marked ${r.pin.name}. Move it like anything you write, or take it off from Mark a place.`);
        return;
      }
      const { elements } = outlineFromParts([{ placeId: r.placeId, fc: r.fc, region: r.region }], proj);
      // If the names are showing, the new place gets its names too, in the same state.
      const els = all();
      const st = roleState(els, "label");
      let labels: ExcalidrawElement[] = [];
      if (st.present && choice.kind === "built-in" && (childrenOf(choice.place).length || choice.place.hasNames)) {
        labels = (await namesFor(proj, [choice.place])).elements;
        if (!st.visible) labels = setRoleVisible(labels, "label", false);
      }
      // Record it on the note first (for search and My Notes), then draw it.
      await flush();
      const page = await addPlacesToPage(meta.id, [id], joinNames([name, r.name]));
      if (page) {
        setPageIds(page.places ?? [page.placeId]);
        setName(page.name);
        setTitle(page.title);
      }
      if (choice.kind === "built-in" && placeVersion(choice.place) > dataVersion.current) {
        setVersion(placeVersion(choice.place));
      }
      apply(withMapParts(all(), [...elements, ...labels]));
      requestAnimationFrame(() => apiRef.current && fit(apiRef.current));
      scheduleSync();
      toast(`Added ${r.name}. Everything you wrote stays where it was.`);
    } catch (e) {
      toast(e instanceof OnlineError ? e.message : `${choice.place.name} didn't load. Check your connection and try again.`);
    } finally {
      setBusy(null);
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
    toast(`Marked ${p.name}. Move it like anything you write, or take it off from Mark a place.`);
  };

  const openMarks = () => {
    setMarks(pagePins(all()));
    setMarking(true);
  };

  /** Takes a marked place off: its dot and its name. */
  const removeMark = (mark: PinMark) => {
    setRemoving(null);
    apply(removePin(all(), mark.group));
    toast(`Removed the ${mark.name} mark.`);
  };

  /**
   * Takes one place off a combined page: its outline and lines go, everything written stays.
   * Names belong to the whole page, so they're redrawn for the places that remain.
   */
  const removePlace = async (row: PagePlaceRow) => {
    setRemoving(null);
    if (pageIds.length < 2) return;
    setBusy("remove");
    try {
      await flush();
      let els = removePlaceParts(all(), row.id);
      if (roleState(els, "label").present) {
        const proj = pageProjection(els);
        const stay = nameSources.filter((p) => p.id !== row.id);
        els = swapLabels(els, proj && stay.length ? (await namesFor(proj, stay)).elements : []);
      }
      const nameOf = (id: string) => props.places?.find((p) => p.id === id)?.name;
      const typeOf = (id: string): PlaceType => props.places?.find((p) => p.id === id)?.type ?? "place";
      const page = await removePlaceFromPage(meta.id, row.id, nameWithout(name, pageIds, row.id, nameOf), typeOf);
      if (page) {
        setPageIds(page.places ?? [page.placeId]);
        setName(page.name);
        setTitle(page.title);
      }
      apply(els);
      requestAnimationFrame(() => apiRef.current && fit(apiRef.current));
      scheduleSync();
      toast(`Removed ${row.name} from this page. Everything you wrote stays where it was.`);
    } catch {
      toast(`${row.name} couldn't be removed. Check your connection and try again.`);
    } finally {
      setBusy(null);
    }
  };

  // The places on this page as the Add a place sheet lists them. An online place has no entry
  // in the place list, so its name comes from the page's own name ("Rajasthan + Sambhar Lake").
  const nameParts = name.split(" + ");
  const onPage: PagePlaceRow[] = pageIds.map((id, i) => {
    const p = props.places?.find((x) => x.id === id);
    if (p) return { id, name: p.name, kind: placeKind(p) };
    return { id, name: nameParts.length === pageIds.length ? nameParts[i] : "A place found online", kind: "Found online" };
  });

  // The thin lines inside: one name if every place calls them the same, else a general one.
  const innerNames = [
    ...new Set(
      (pagePlaces.length ? pagePlaces : [{ id: meta.placeId, type: meta.type }]).map((p) => innerLinesName(p)),
    ),
  ].filter(Boolean) as string[];
  const innerName = innerNames.length === 1 ? innerNames[0] : innerNames.length ? "Border lines" : null;
  const combined = pageIds.length > 1;
  // The line under the name says which place the page is on: "State in India", or with a note
  // of its own name, "Rajasthan, state in India". The main place is the first one on the page.
  const main = props.places?.find((p) => p.id === pageIds[0]);
  const kind = placeKind(main ?? { type: meta.type, parent: meta.parent });
  const subtitle =
    combined ? (title === name ? `${pageIds.length} places on one page` : `${name}, ${pageIds.length} places`)
    // An online place's name already says where it is ("Amsterdam, North Holland, Netherlands").
    : !main && meta.type === "place" ? name
    : title === name ? kind
    : `${name}, ${kind.charAt(0).toLowerCase()}${kind.slice(1)}`;
  const outlineOf = combined ? "a place on this page" : name;

  return (
    <div className="page">
      <Toolbar
        title={title}
        subtitle={subtitle}
        onAddPlace={() => setAdding(true)}
        onMark={openMarks}
        onRename={(t) => void rename(t)}
        busy={busy}
        inner={innerName && roles.inner.present ? { label: innerName, ...roles.inner, onToggle: toggleInner } : null}
        labels={
          roles.label.present || nameSources.length
            ? { label: "Names", ...roles.label, onToggle: () => void toggleLabels() }
            : null
        }
        onSvg={() => void onSvg()}
        onPrint={() => void onPrint()}
      />

      {outdated && !noticeHidden && (
        <div className="notice" role="status">
          <Icon name="refresh" />
          <p>There's a newer outline for {outlineOf}. Your notes stay where they are.</p>
          <button className="btn btn-quiet" onClick={() => setNoticeHidden(true)}>
            Not now
          </button>
          <button className="btn" onClick={() => setConfirmUpdate(true)}>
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

      {adding && (
        <AddPlaceSheet
          places={props.places}
          onPage={onPage}
          onPick={(c) => void addPlace(c)}
          onRemove={(row) => {
            setAdding(false);
            setRemoving({ kind: "place", row });
          }}
          onCancel={() => setAdding(false)}
        />
      )}

      {marking && (
        <MarkSheet
          marks={marks}
          onPick={markPlace}
          onRemove={(mark) => {
            setMarking(false);
            setRemoving({ kind: "pin", mark });
          }}
          onCancel={() => setMarking(false)}
        />
      )}

      {removing?.kind === "place" && (
        <Sheet
          title={`Remove ${removing.row.name} from this page?`}
          confirmLabel="Remove place"
          danger
          busy={busy === "remove"}
          onConfirm={() => void removePlace(removing.row)}
          onCancel={() => {
            setRemoving(null);
            setAdding(true);
          }}
        >
          <p>
            Its outline and its lines come off this page. Everything you've written stays where it is, so check
            anything you wrote about {removing.row.name}.
          </p>
        </Sheet>
      )}

      {removing?.kind === "pin" && (
        <Sheet
          title={`Remove the ${removing.mark.name} mark?`}
          confirmLabel="Remove mark"
          danger
          onConfirm={() => removeMark(removing.mark)}
          onCancel={() => {
            setRemoving(null);
            openMarks();
          }}
        >
          <p>The dot and its name come off the map. Nothing else on the page changes.</p>
        </Sheet>
      )}

      {confirmUpdate && (
        <Sheet
          title="Update the outline?"
          confirmLabel="Update outline"
          busy={busy === "outline"}
          onConfirm={() => void updateOutline()}
          onCancel={() => setConfirmUpdate(false)}
        >
          <p>
            The borders and lines are redrawn from the newer map data. Your writing and marks stay where they are, but
            a border may move slightly, so check anything you wrote right on a line.
          </p>
        </Sheet>
      )}
    </div>
  );
}
