import { z } from "zod";

// Place ids look like the ones in places.json ("in-rajasthan", "usa"). Note ids use the same
// characters: new notes get a random UUID, and notes from before kept their place id.
const slug = z.string().regex(/^[a-z0-9-]{1,120}$/);
export const placeId = slug;
export const noteId = slug;

export const pageBody = z.object({
  placeId,
  /** Every place on the page, the main one first, when there's more than one. */
  places: z.array(placeId).max(20).default([]),
  /** The note's own name, picked by the user. */
  title: z.string().trim().min(1).max(120),
  /** The place's name, for showing it without the place list. */
  name: z.string().trim().min(1).max(120),
  type: z.enum(["region", "country", "state", "district", "place"]),
  dataVersion: z.string().min(1).max(20),
  scene: z.looseObject({
    type: z.literal("excalidraw"),
    elements: z.array(z.unknown()).max(20_000),
    appState: z.record(z.string(), z.unknown()).optional(),
    files: z.record(z.string(), z.unknown()).optional(),
  }),
  // A small picture for the My Notes grid. Only image data URLs, so it can't carry a script.
  thumb: z
    .string()
    .max(200_000)
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/)
    .optional(),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
  deleted: z.boolean().default(false),
});

export type PageBody = z.infer<typeof pageBody>;

// Where a device left off pulling: the server time of the last row it saw (microseconds)
// and that row's note id, to break ties between rows saved in the same microsecond.
export const pullQuery = z.object({
  since: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  after: z.union([noteId, z.literal("")]).default(""),
});
