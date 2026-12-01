import { exportToCanvas, exportToSvg } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { download } from "./download";
import { visibleElements } from "./mapElements";

type Scene = { elements: readonly ExcalidrawElement[]; appState: AppState; files: BinaryFiles };

const exportState = (appState: AppState) => ({
  ...appState,
  exportBackground: true,
  viewBackgroundColor: "#ffffff",
  exportWithDarkMode: false,
});

/** The page as an SVG element: vector, so it stays sharp at any zoom and when printed. */
export function pageSvg({ elements, appState, files }: Scene) {
  return exportToSvg({
    elements: visibleElements(elements),
    appState: exportState(appState),
    files,
    exportPadding: 24,
  });
}

export const fileSafe = (name: string) => name.replace(/[^\w\- ]+/g, "").trim() || "map";

export async function downloadSvg(scene: Scene, name: string) {
  const svg = await pageSvg(scene);
  const text = new XMLSerializer().serializeToString(svg);
  download(new Blob([text], { type: "image/svg+xml" }), `${fileSafe(name)}.svg`);
}

/**
 * Opens the print dialog with just the page, so "Save as PDF" gives a vector PDF.
 * Done inside the app (not a new window) so it works from the home-screen app on iPad.
 */
export async function printPage(scene: Scene, name: string) {
  const svg = await pageSvg(scene);
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  const holder = document.createElement("div");
  holder.id = "print-root";
  const title = document.createElement("h1");
  title.textContent = name;
  holder.append(title, svg);
  document.body.append(holder);
  document.body.classList.add("printing");
  const done = () => {
    document.body.classList.remove("printing");
    holder.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  // Give Safari a frame to lay the page out before printing.
  requestAnimationFrame(() => {
    window.print();
    // Some browsers don't send afterprint; clean up anyway once the dialog returns.
    setTimeout(done, 1000);
  });
}

/** A small JPEG for the My Notes grid (a picture is fine here: it's only a preview). */
export async function pageThumb({ elements, appState, files }: Scene): Promise<string | null> {
  const shown = visibleElements(elements);
  if (!shown.length) return null;
  const canvas = await exportToCanvas({
    elements: shown,
    appState: exportState(appState),
    files,
    maxWidthOrHeight: 360,
    exportPadding: 12,
  });
  return canvas.toDataURL("image/jpeg", 0.78);
}

