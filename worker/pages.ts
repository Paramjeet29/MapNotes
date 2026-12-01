import { Hono } from "hono";
import type { Db } from "./db";
import { pageBody, placeId, pullQuery } from "./schema";

export type AppEnv = { Bindings: Env; Variables: { userId: string; pool: Db } };

/** Rows per pull. Pages can be a few MB each, so this stays small to keep Worker memory low. */
export const PULL_LIMIT = 10;

/** What a deleted page keeps: nothing of the notes. */
const EMPTY_SCENE = JSON.stringify({ type: "excalidraw", version: 2, elements: [], appState: {}, files: {} });

type Row = {
  place_id: string;
  name: string;
  type: string;
  data_version: string;
  scene: unknown;
  thumb: string | null;
  created_at: string | number;
  updated_at: string | number;
  deleted: boolean;
  cursor_us: string;
};

// The key rule for every query here: user_id comes from the server-side session
// (c.get("userId")), never from the request, so a user only ever reaches their own rows.
export const pages = new Hono<AppEnv>();

// GET /api/pages?since=<µs>&after=<placeId>
// This user's pages the server changed after that point, oldest first, PULL_LIMIT at a time.
pages.get("/", async (c) => {
  const q = pullQuery.safeParse({ since: c.req.query("since"), after: c.req.query("after") });
  if (!q.success) return c.json({ error: "invalid" }, 400);

  const { rows } = await c.get("pool").query<Row>(
    `select place_id, name, type, data_version, scene, thumb, created_at, updated_at, deleted,
            (extract(epoch from server_updated_at) * 1000000)::bigint::text as cursor_us
       from pages
      where user_id = $1
        and (server_updated_at, place_id) >
            (timestamptz 'epoch' + $2::bigint * interval '1 microsecond', $3::text)
      order by server_updated_at, place_id
      limit $4`,
    [c.get("userId"), q.data.since, q.data.after, PULL_LIMIT],
  );

  return c.json({
    pages: rows.map((r) => ({
      placeId: r.place_id,
      name: r.name,
      type: r.type,
      dataVersion: r.data_version,
      scene: r.scene,
      thumb: r.thumb ?? undefined,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      deleted: r.deleted,
      cursor: { since: Number(r.cursor_us), after: r.place_id },
    })),
    more: rows.length === PULL_LIMIT,
  });
});

// PUT /api/pages/:placeId → save one page. The newest updatedAt wins.
pages.put("/:placeId", async (c) => {
  const id = placeId.safeParse(c.req.param("placeId"));
  const body = pageBody.safeParse(await c.req.json().catch(() => null));
  if (!id.success || !body.success) return c.json({ error: "invalid" }, 400);
  const p = body.data;
  // A device clock far in the future would make its copy win forever.
  if (p.updatedAt > Date.now() + 5 * 60_000) return c.json({ error: "clock" }, 400);

  const { rows } = await c.get("pool").query(
    `insert into pages (user_id, place_id, name, type, data_version, scene, thumb,
                        created_at, updated_at, deleted)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10)
     on conflict (user_id, place_id) do update set
       name = excluded.name, type = excluded.type, data_version = excluded.data_version,
       scene = excluded.scene, thumb = excluded.thumb,
       updated_at = excluded.updated_at, deleted = excluded.deleted,
       server_updated_at = now()
     where pages.updated_at < excluded.updated_at
     returning updated_at`,
    [
      c.get("userId"),
      id.data,
      p.name,
      p.type,
      p.dataVersion,
      p.deleted ? EMPTY_SCENE : JSON.stringify(p.scene),
      p.deleted ? null : (p.thumb ?? null),
      p.createdAt,
      p.updatedAt,
      p.deleted,
    ],
  );
  // No row back means the server already has a newer copy: the device should pull.
  return rows.length === 1 ? c.json({ saved: true }) : c.json({ saved: false }, 409);
});

// DELETE /api/pages/:placeId → soft delete, so the delete reaches the other devices too.
pages.delete("/:placeId", async (c) => {
  const id = placeId.safeParse(c.req.param("placeId"));
  if (!id.success) return c.json({ error: "invalid" }, 400);
  await c.get("pool").query(
    `update pages
        set deleted = true, scene = $3::jsonb, thumb = null,
            updated_at = greatest(updated_at + 1, $4::bigint), server_updated_at = now()
      where user_id = $1 and place_id = $2`,
    [c.get("userId"), id.data, EMPTY_SCENE, Date.now()],
  );
  return c.json({ ok: true });
});
