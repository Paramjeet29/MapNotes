// npm run dev: the app and API on http://localhost:8787, against a Neon dev branch.
//
// In production the Worker reaches Neon through Hyperdrive, which doesn't exist on this PC, so
// wrangler needs a plain Postgres address to use in its place. This reads it from .dev.vars
// (DEV_DATABASE_URL), so one command is enough, like Hoku's dev:backend.
//
// 1. Builds the app (the Worker serves it from web/dist; skip with: npm run dev -- --no-build).
// 2. Starts the Worker (wrangler dev) on :8787 with that address standing in for Hyperdrive.
//
// Anything else after `--` goes to wrangler (npm run dev -- --port 8788).
// For a database on this PC instead, with no Neon account, use npm run dev:local.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const HYPERDRIVE_VAR = "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

const read = (file) => (existsSync(join(ROOT, file)) ? parseEnv(readFileSync(join(ROOT, file), "utf8")) : null);

const devVars = read(".dev.vars");
if (!devVars) {
  console.error("No .dev.vars yet. Copy .dev.vars.example to .dev.vars and fill it in.");
  process.exit(1);
}

// From .dev.vars, like every other local setting (a value set in the shell still wins).
const database = process.env[HYPERDRIVE_VAR] || devVars.DEV_DATABASE_URL;
if (database && !/^postgres(ql)?:\/\/\S+$/.test(database)) {
  console.error(
    "DEV_DATABASE_URL in .dev.vars isn't a Postgres connection string. It should start with postgresql://",
  );
  process.exit(1);
}
if (!database) {
  console.error(
    [
      "npm run dev needs a database to stand in for Hyperdrive.",
      "Add your Neon dev branch's connection string to .dev.vars, as app_user and not the owner:",
      "",
      '  DEV_DATABASE_URL="postgresql://app_user:PASSWORD@DEV-BRANCH-HOST/neondb?sslmode=require"',
      "",
      "Use a dev branch, never production. Or run npm run dev:local for a database on this PC.",
    ].join("\n"),
  );
  process.exit(1);
}

const args = process.argv.slice(2);
const build = !args.includes("--no-build");
const wranglerArgs = args.filter((a) => a !== "--no-build");
if (!wranglerArgs.includes("--port")) wranglerArgs.push("--port", "8787");

if (build) {
  const r = spawnSync("npm", ["run", "build", "-w", "web"], { cwd: ROOT, stdio: "inherit", shell: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const wrangler = spawn("npx", ["wrangler", "dev", ...wranglerArgs], {
  cwd: ROOT,
  stdio: "inherit",
  shell: true,
  env: { ...process.env, [HYPERDRIVE_VAR]: database },
});
wrangler.on("exit", (code) => process.exit(code ?? 0));
process.on("SIGINT", () => wrangler.kill("SIGINT"));
process.on("SIGTERM", () => wrangler.kill("SIGTERM"));
