// npm run dev:local: the whole app on this computer, with no Neon account needed.
//
// 1. Starts a local Postgres (PGlite) on 127.0.0.1:5433, keeping its data in .local-db/ between
//    runs, and applies any migration it hasn't had yet.
// 2. Builds the app (skip with: npm run dev:local -- --no-build).
// 3. Starts the Worker (wrangler dev) on http://localhost:8787, pointed at that database.
//
// Secrets and keys come from .dev.vars as usual. Ctrl+C stops everything.
// For working against a Neon dev branch instead, see the README ("Local dev with a database").
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA = join(ROOT, ".local-db");
const PORT = Number(process.env.LOCAL_DB_PORT ?? 5433);

if (!existsSync(join(ROOT, ".dev.vars"))) {
  console.error("No .dev.vars yet. Copy .dev.vars.example to .dev.vars and fill in BETTER_AUTH_SECRET.");
  process.exit(1);
}

// ---------- the database ----------

const db = await PGlite.create({ dataDir: DATA });
await db.exec(`create table if not exists public._migrations (name text primary key, applied_at timestamptz not null default now())`);
const done = new Set((await db.query(`select name from public._migrations`)).rows.map((r) => r.name));
for (const file of readdirSync(join(ROOT, "migrations")).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort()) {
  if (done.has(file)) continue;
  // 0003 only sets up the restricted login Neon uses; locally the Worker connects as the owner.
  if (file.startsWith("0003_")) continue;
  await db.transaction(async (tx) => {
    await tx.exec(readFileSync(join(ROOT, "migrations", file), "utf8"));
    await tx.query(`insert into public._migrations (name) values ($1)`, [file]);
  });
  console.log(`local database: ran ${file}`);
}

const server = new PGLiteSocketServer({ db, port: PORT, host: "127.0.0.1", maxConnections: 10 });
await server.start();
console.log(`local database: ready on 127.0.0.1:${PORT} (data in .local-db/)`);

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  await server.stop().catch(() => {});
  await db.close().catch(() => {});
  process.exit(code);
}

// ---------- build, then the Worker ----------

if (!process.argv.includes("--no-build")) {
  const build = spawnSync("npm", ["run", "build", "-w", "web"], { cwd: ROOT, stdio: "inherit", shell: true });
  if (build.status !== 0) await stop(build.status ?? 1);
}

const wrangler = spawn("npx", ["wrangler", "dev", "--port", "8787"], {
  cwd: ROOT,
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`,
  },
});
wrangler.on("exit", (code) => void stop(code ?? 0));
process.on("SIGINT", () => {
  wrangler.kill("SIGINT");
  void stop(0);
});
process.on("SIGTERM", () => {
  wrangler.kill("SIGTERM");
  void stop(0);
});
