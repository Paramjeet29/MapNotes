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
npm run dev:local        # everything on this PC: local database + app + API on http://localhost:8787
npm run dev              # build, then app + API on 8787 against a Neon dev branch (setup below)
npm run db:migrate       # run new migrations against the database in .env's DATABASE_URL
                         # (run it before deploying a Worker that needs them)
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
| `npx wrangler secret put GEOAPIFY_API_KEY` | free key from geoapify.com (optional) | Searching places that aren't built in (cities, lakes, other countries' provinces) and "Mark a place" |
| `.dev.vars` (copy `.dev.vars.example`) | the same, for local dev | `wrangler dev` |
| `.env` → `DATABASE_URL`, `APP_USER_PASSWORD` | owner connection string, app_user's password | `npm run db:migrate` |
| `.dev.vars` → `DEV_DATABASE_URL` | Neon **dev branch**, as app_user | The database for `npm run dev` |
| `web/.env` (copy `web/.env.example`) | optional `VITE_MAPS_BASE_URL` | Serving map data from elsewhere |

Without Google keys, sign-in is email and password only; the Google button says it isn't set up.
Without the Geoapify key, search finds only the built-in places and says that searching for more
isn't set up.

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

### Running it locally

**The easy way: `npm run dev:local`.** Fill `.dev.vars` (copy `.dev.vars.example`), then run it and open
http://localhost:8787. It starts a local Postgres on 127.0.0.1:5433 (data kept in `.local-db/`, not
committed; delete the folder to start fresh), applies any new migration, builds the app and starts the
Worker. No Neon account needed. Ctrl+C stops everything. `npm run dev:local -- --no-build` skips the build.

**Against a Neon dev branch** (closer to production): in Neon create a `dev` branch from `production`,
run `npm run db:migrate` with `.env`'s `DATABASE_URL` set to that branch's owner string, then put the
branch's **app_user** connection string in `.dev.vars` once:

```
DEV_DATABASE_URL="postgresql://app_user:PASSWORD@DEV-BRANCH-HOST/neondb?sslmode=require"
```

From then on `npm run dev` is the only command: it builds the app and starts the Worker on
http://localhost:8787, with that address standing in for Hyperdrive (which only exists on Cloudflare).
`npm run dev -- --no-build` skips the build. Never point it at the production branch.

**Hot reload for screen work:** keep either of the above running and, in a second window, run
`npm run dev:web`, then use http://localhost:5173. It forwards `/api` to 8787.

## How it works

- **Notes.** A place can have several notes ("Rajasthan forts", "Rajasthan rivers"). Picking a place in
  search opens a sheet with its notes and a name for a new one; tapping the title on a page renames it.
  Each note has its own id (a UUID; notes from before this kept their place id) and is keyed
  `page:<id>` in IndexedDB and `(user_id, id)` on the server, with the place in `placeId`. The outline is
  saved *inside* the note with the writing (as locked Excalidraw lines), so a note always reopens
  exactly as saved. A new note is saved empty and draws its outline the first time it opens.
- **Several places on one page.** "Add another place" in the new-note sheet puts places together
  (India + Pakistan, Rajasthan + Gujarat, built-in or online), drawn at one scale where they really are.
  "Add a place" on a page adds another outline at the page's own scale, so nothing written moves; the
  page just grows. The note keeps its main place in `placeId` and every place in `places` (migration
  0006), so searching any of them finds it. Names, border lines and "Update outline" cover every
  built-in place on the page; an online place's outline is kept as it is.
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
- **Built-in places** (work offline, India's official boundaries):
  - the World, six continents and South Asia (India and its 8 neighbours; "SAARC" finds it too),
    with country lines and names;
  - every country, with province lines and names;
  - India's states and districts.

  Search ranks the World and regions first, then India's states, countries, districts.
  World and continent pages use the Equal Earth projection so sizes stay fair; the rest use Mercator.
- **Everything else is found online** (Geoapify with OpenStreetMap data): cities, lakes, parks,
  monuments, other countries' provinces. Search shows these under the built-in results.
  - The Worker (`worker/places.ts`) only checks the request, adds the key and caches Geoapify's answer,
    passing it through without reading it, so it uses almost no CPU. The app does the rest on the
    device (`web/src/lib/online.ts`, `onlineData.ts`, `onlineGeo.ts`; the clipping part loads only when
    an online place is opened).
  - A place with a border opens as its own page. Its outline is simplified and fitted to India's
    official boundary first: a place OpenStreetMap puts in another country loses any part inside
    India's boundary (Aksai Chin from Xinjiang), and a place inside it is shown as a pin on India's
    own map instead. Slivers left along the border are dropped.
  - A single spot (a peak, a monument) is pinned on the built-in map it's in: an Indian district,
    else an Indian state, else a country (the one the search result names, for points on a border
    such as Everest).
  - The outline is saved inside the note, so it reopens offline. Online notes are type `place`.
  - "Mark a place" on any page drops a dot and a name for any place found online.
  - The Geoapify key stays in the Worker. Searches are limited to 60 a minute per address and cached
    by Cloudflare for a week (outlines for a month), so repeats don't use the free allowance.
- **Names (quiz mode).** "Names" adds the names of the places inside the page: countries on the World and
  continents, provinces on a country, states on India, districts on a state. They're placed at the point
  deepest inside each place (stored in the map file by the build, or worked out from each state's or
  district's file for India). Turning them off hides them for self-testing.
- **Map data updates.** Rebuild `map-outlines/out` (see `map-outlines/README.md`). Each rebuilt place carries
  a `version` date in places.json; pages drawn from older data then show "Update outline", which swaps
  the borders and keeps the notes. Places without a version date from `DATA_VERSION` in
  `web/src/lib/config.ts`.

## Known limits

- **Password sign-in and the Workers Free plan.** Hashing a password takes more CPU than the Free plan's
  10 ms per request, so email sign-up and sign-in may fail there. Google sign-in doesn't hash. The Workers
  Paid plan has no such problem.
- **Precache size.** The first visit downloads about 8 MB (Excalidraw includes lazily loaded diagram
  tools). After that it's cached.
- **Console noise.** Chrome logs a CSP error for each of Excalidraw's CDN font fallbacks; the fonts
  load from this site, and the CSP stays strict on purpose.
- **Russia** shows a thin line along the 180° meridian, where the source data splits it into two pieces.
- **Data to verify** before relying on it: district lists outside Rajasthan, and the province lines on other countries' pages (Natural Earth; India's neighbours are checked). See `map-outlines/README.md`.
- **Map data size.** About 23 MB in 1,070 files. Each file is downloaded the first time its page opens, then works offline.
- **Online search** needs the Geoapify key and an internet connection. The free plan allows 3,000
  requests a day; Cloudflare's cache (which saves most of them) works fully once the app is on a
  custom domain. Credit to Geoapify and OpenStreetMap is shown under online results and at the
  bottom of the home screen.
