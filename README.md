# Map Notes

A study app for government-exam map prep. Search a place, its exam-correct outline opens as a page,
write on it with the Apple Pencil, and the page saves by itself. Works offline; signing in syncs pages
across devices.

```
web/            React + Vite PWA (Excalidraw canvas, IndexedDB, service worker)
worker/         Cloudflare Worker: Hono + Better Auth + zod, Neon Postgres through Hyperdrive
migrations/     SQL to run in Neon (auth tables, pages, app_user grants)
map-outlines/   prepared outline data (out/) and build.py; copied into web/public/maps on every build
test/           API tests on PGlite (Postgres in memory, no Neon needed)
wrangler.jsonc  one Worker serves the app and /api on the same domain
```

This follows the implementation guide with the backend (Hono + Better Auth + Neon on Cloudflare);
`map-outlines/implementation.md` is the earlier, device-only version of it. Where the code differs
from it, the code says why in a comment: own Mercator instead of d3-geo (Russia, the USA and New Zealand
cross the 180° line), JPEG thumbnails instead of SVG (an SVG of a full outline is often over 200 KB),
and pulls that follow the server's clock instead of the device's.

## Commands

npm only. Run from PowerShell with `D:\` paths (Git Bash's `/d/` paths can break vitest).

```powershell
npm install
npm test                 # API tests (PGlite) + app tests (search, projection, page parts)
npm run typecheck        # Worker + app
npm run build            # copies maps + fonts into web/public, builds web/dist
npm run dev:web          # app only, http://localhost:5173 (API calls go to :8787)
npm run dev              # build, then app + API together on http://localhost:8787 (needs the setup below)
npm run db:migrate       # run new migrations against the database in .env's DATABASE_URL
```

npm 11: if wrangler won't start, run `npm approve-scripts workerd esbuild`, then `npm install`.

## What you need to fill in

Nothing secret is in the code. Every value below is a placeholder until you add it.

| Where | What | Used for |
| --- | --- | --- |
| `wrangler.jsonc` → `hyperdrive[0].id` | id from step 3 | The Worker reaching Neon |
| `wrangler.jsonc` → `vars.BETTER_AUTH_URL` | `https://your-domain` | Login cookies, redirects |
| `npx wrangler secret put BETTER_AUTH_SECRET` | `openssl rand -base64 32` | Signing sessions |
| `npx wrangler secret put GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from Google Cloud Console (optional) | "Continue with Google" |
| `.dev.vars` (copy `.dev.vars.example`) | the same, for local dev | `wrangler dev` |
| `.env` → `DATABASE_URL`, `APP_USER_PASSWORD` | owner connection string, app_user's password | `npm run db:migrate` |
| `.env` → `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` | Neon **dev branch**, as app_user | Local database for `wrangler dev` |
| `web/.env` (copy `web/.env.example`) | optional `VITE_MAPS_BASE_URL` | Serving map data from elsewhere |

Without Google keys, sign-in is email and password only; the Google button says it isn't set up.

## Setup (once)

1. **Neon.** Create a project in Singapore and turn on point-in-time restore.
2. **Tables.** Copy `.env.example` to `.env`, set `DATABASE_URL` to the **owner's** connection string
   (neondb_owner, from Neon's Connect button) and `APP_USER_PASSWORD` to a long random password, then:
   ```powershell
   npm run db:migrate
   ```
   It creates `app_user`, runs every file in `migrations/` once, and records what it ran in
   `_migrations`, so running it again only runs new files. (Or paste the files into the Neon SQL Editor
   in order; `0003` says how to create the role by hand.)
3. **Hyperdrive.** Use app_user's **direct** (not `-pooler`) connection string:
   ```powershell
   npx wrangler hyperdrive create mapnotes-db --connection-string="postgresql://app_user:PASSWORD@HOST.neon.tech/neondb?sslmode=require" --caching-disabled
   ```
   Put the printed id in `wrangler.jsonc`. `--caching-disabled` matters: notes must always be fresh.
4. **Secrets.** `npx wrangler secret put BETTER_AUTH_SECRET` (and the Google pair if you want it).
5. **Google (optional).** OAuth client of type "Web application", redirect URL
   `https://your-domain/api/auth/callback/google` (and `http://localhost:8787/api/auth/callback/google` for dev).
6. **Domain.** After the first deploy: Workers → mapnotes → Settings → Domains & Routes. Then update
   `BETTER_AUTH_URL` and the Google redirect. In the Cloudflare dashboard turn on Always Use HTTPS,
   Bot Fight Mode and minimum TLS 1.2.

Deploying (when you're ready) is `npm run build` then `npx wrangler deploy`. Nothing in this repo deploys
on its own.

### Local dev with a database

Point `.env`'s `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` at a Neon dev branch (with the
migrations run), fill `.dev.vars`, then `npm run dev` and open http://localhost:8787. For quick UI work,
`npm run dev:web` serves the app with hot reload on 5173 and forwards `/api` to 8787.

## How it works

- **Pages.** One page per place, keyed `page:<placeId>` in IndexedDB. The outline is saved *inside* the
  page with the notes (as locked Excalidraw lines), so a page always reopens exactly as saved.
- **Saving.** 1.5 s after the last stroke, and whenever the app is put away. Scrolling and zooming
  aren't saved, so just looking at a page doesn't move it to the top of My Notes.
- **Sync.** Signed in, changed pages go to `PUT /api/pages/:id` a few seconds later; the newest
  `updatedAt` wins (409 means the server's copy is newer, and the next pull brings it). Pulls use the
  server's own timestamp as a cursor, 10 at a time. Deletes are soft, so they reach every device.
- **Security.** The browser never touches the database. `user_id` always comes from the session,
  never the request; all SQL is parameterized; bodies are validated with zod and capped at 3 MB; sign-in
  is rate-limited per address and the API per user. Signing out removes the notes from the device
  (after warning about unsynced pages). Thumbnails are image data URLs shown in `<img>`.
- **Offline.** The service worker precaches the app; each outline is cached the first time it opens.
  Excalidraw's fonts are served from `/fonts`, not a CDN.
- **Names (quiz mode).** "Names" adds district names on a state page (state names on India), placed at
  the point deepest inside each place. Turning them off hides them for self-testing.
- **Map data updates.** Replace `map-outlines/out`, bump `DATA_VERSION` in `web/src/lib/config.ts`.
  Older pages then show "Update outline", which swaps the borders and keeps the notes.

## Known limits

- **Password sign-in and the Workers Free plan.** Hashing a password takes more CPU than the Free plan's
  10 ms per request, so email sign-up and sign-in may fail there. Google sign-in doesn't hash. The Workers
  Paid plan has no such problem.
- **Precache size.** The first visit downloads about 8 MB (Excalidraw includes lazily loaded diagram
  tools). After that it's cached.
- **Console noise.** Chrome logs a CSP error for each of Excalidraw's CDN font fallbacks; the fonts
  load from this site, and the CSP stays strict on purpose.
- **Russia** shows a thin line along the 180° meridian, where the source data splits it into two pieces.
- **Data to verify** before relying on it: district lists outside Rajasthan (see `map-outlines/README.md`).
