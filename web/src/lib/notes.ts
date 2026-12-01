// Small rules about notes, kept apart from storage so they're easy to test.

/** One line, no runs of spaces, at most 120 characters (the server's limit). */
export const cleanTitle = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 120);

/** "Rajasthan" for the first note on a place, then "Rajasthan 2", "Rajasthan 3"… */
export function suggestTitle(placeName: string, notes: { title: string }[]) {
  const taken = new Set(notes.map((n) => n.title.toLowerCase()));
  if (!taken.has(placeName.toLowerCase())) return placeName;
  let n = notes.length + 1;
  while (taken.has(`${placeName} ${n}`.toLowerCase())) n++;
  return `${placeName} ${n}`;
}

/**
 * Notes saved before a place could have several were keyed by the place and had no title:
 * the place id becomes the note id and the place name its title, so nothing has to move.
 */
export function upgradeNote<T extends { id?: string; title?: string; placeId: string; name: string }>(
  p: T,
): T & { id: string; title: string } {
  return { ...p, id: p.id ?? p.placeId, title: p.title ?? p.name };
}
