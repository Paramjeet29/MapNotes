# Map Notes

A study app for government-exam map prep. Search a place; its outline (India's official boundaries)
opens as an Excalidraw page to write on with an Apple Pencil. A place can have several named notes,
and a note can hold several places drawn together (India + Pakistan).
Works offline; signing in syncs notes. Live at https://mapnotes.paramjeetxapp.workers.dev.

- **Overview, setup, deploy, how it works, known limits:** [README.md](README.md).
- **Map data (sources, build scripts, fixes, gaps):** [map-outlines/README.md](map-outlines/README.md).

## Stack and layout (npm workspaces: root = Worker, `web/` = app)

```
web/            React 19 + Vite PWA: Excalidraw canvas, IndexedDB (idb-keyval), service worker
worker/         Cloudflare Worker: Hono + Better Auth + zod; Neon Postgres through Hyperdrive
migrations/     NNNN_*.sql, applied with npm run db:migrate (tracked in public._migrations)
map-outlines/   build.py (India) + build-world.mjs (World, continents, countries) → out/
test/           Worker tests on PGlite (no Neon needed)
scripts/        migrate.mjs, dev-local.mjs
wrangler.jsonc  one Worker serves the app files and /api on the same origin
```

- One origin on purpose: only `/api/*` runs the Worker (`run_worker_first`); every other file is served
  as a static asset with no Worker CPU. Don't split into Pages + Worker: the login cookie would become
  third-party and Safari on iPad would block it.
- `worker/index.ts` must export only the default (Workers treat named exports as handlers); the app
  itself is built in `worker/app.ts`.
- Every notes query filters by `user_id` from the session, never from the request.
- `/api/places/*` (online search, Geoapify) is a pass-through: it checks, adds the key and caches,
  without parsing. Filtering, simplifying and fitting outlines to India's boundary happen in the app
  (`web/src/lib/online.ts`, `onlineData.ts`, `onlineGeo.ts`) to keep Worker CPU near zero. Bump
  `CACHE_VERSION` in `worker/places.ts` if what's cached changes shape.

## Commands

**npm only.** Run from **PowerShell with `D:\`** (Git Bash's `/d/` paths can break vitest).

```powershell
npm run dev              # build + Worker on :8787 against the Neon dev branch in .dev.vars (DEV_DATABASE_URL)
npm run dev:local        # everything on this PC: local Postgres (.local-db/) + build + Worker on :8787
npm run dev:web          # hot reload on :5173, /api forwarded to :8787 (run alongside dev:local)
npm test                 # Worker tests (test/) + app tests (web/src/**/*.test.ts)
npm run typecheck        # Worker + app
npm run build            # copies map data + fonts into web/public, builds web/dist
npm run db:migrate       # new migrations → the database in .env's DATABASE_URL (owner role)
node map-outlines/build-world.mjs   # rebuild World/continents/countries; leaves India's files alone
```

npm 11: if wrangler won't start, `npm approve-scripts workerd esbuild`, then `npm install`.

## Deploy and secrets

Nothing deploys on its own (no CI). Deploy = `npm run db:migrate` (if there are new migrations), then
`npm run build`, then `npx wrangler deploy`, with the migration first and the deploy straight after.

Worker secrets (`npx wrangler secret put NAME`, list with `npx wrangler secret list`):
`BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GEOAPIFY_API_KEY`. Local values live in
`.dev.vars` (see `.dev.vars.example`); `.env` holds `DATABASE_URL` and `APP_USER_PASSWORD` for
`db:migrate`. Once `.dev.vars` exists, wrangler doesn't read `.env` for the Worker's settings.
Never print or commit secret values; `.dev.vars`, `.env` and `.local-db/` are git-ignored.

| Feature | Needs | Without it |
| --- | --- | --- |
| Sign-in and sync | `BETTER_AUTH_SECRET`, Hyperdrive id in `wrangler.jsonc` | App works on the device only |
| Google sign-in | `GOOGLE_CLIENT_ID` / `_SECRET` (redirect `…/api/auth/callback/google`) | Email and password only |
| Online search, Mark a place | `GEOAPIFY_API_KEY` | Built-in places only |

Workers Free plan: email/password hashing can exceed the 10 ms CPU limit; Google sign-in avoids it.

## Rules

- **Don't commit or push.** The user commits. Finish, typecheck, test, report, leave it uncommitted.
- **India's official boundaries, always.** India and its states/districts come only from the built-in
  data. Online outlines are cut to India's boundary before showing (`fitToIndia`); places inside it are
  pins on India's own map, labelled "India". Never show an OpenStreetMap outline of India or a neighbour
  uncut, and don't add map data that shows Kashmir, Ladakh, Aksai Chin or Arunachal otherwise.
- **Saved pages must keep lining up.** Mercator math in `web/src/lib/projection.ts` stays as it is
  (pages store their projection); Equal Earth is only for `region` pages. Changing an outline file means
  setting `version` for that place in places.json, so older pages offer "Update outline".
- **Schema changes** get a new numbered migration (safe to run twice), a matching zod change in
  `worker/schema.ts`, and a Worker test. Page types: `region | country | state | district | place`.
- **Places on a page:** `placeId` is the main one, `places` lists all (synced). Map parts carry their place
  in `customData.placeId`; added places are drawn with the page's stored projection (`pageProjection`),
  never a new fit, so notes don't move.
- Add a test next to the existing ones when changing logic (`web/src/lib/*.test.ts`, `test/*.test.ts`).
- Comments in plain language that say *why*; user-facing copy in plain, friendly sentences (no jargon,
  no emoji).
- Destructive actions ask first in a `Sheet` (`web/src/components/ui.tsx`): Cancel, then the action,
  at the bottom right.
- Keep the home bundle light: anything importing Excalidraw or polyclip-ts loads lazily
  (`MapPage`, `onlineGeo`).
- Credits must stay visible (home footer, online results): Natural Earth, INDIAN-SHAPEFILES,
  geoBoundaries (Nepal is CC BY), Geoapify, © OpenStreetMap contributors.
