// Fetching a built-in map file. Kept apart from geo.ts so the home screen can use it
// without loading the drawing editor.
import { MAPS_BASE } from "./config";
import type { PlaceFile } from "./geojson";

export async function fetchPlaceFile(file: string): Promise<PlaceFile> {
  const res = await fetch(`${MAPS_BASE}/${file}`);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}
