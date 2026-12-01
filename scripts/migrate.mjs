// Runs migrations/*.sql against Neon from your machine: `npm run db:migrate`.
//
// Reads two values from .env:
//   DATABASE_URL       the OWNER's connection string (neondb_owner), because creating tables and
//                      roles needs the owner. The Worker never uses this one.
//   APP_USER_PASSWORD  the password for app_user, the role the Worker connects as. The script creates
//                      the role (or resets its password) before running 0003's grants.
//
// Each file runs once, inside a transaction, and is recorded in public._migrations. Running it again
// only runs files added since. The SQL is written to be safe to repeat as well, so it's fine if some
// of it was already run by hand in the Neon SQL Editor.
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";

const dir = new URL("../migrations/", import.meta.url);
const url = process.env.DATABASE_URL;
const appPassword = process.env.APP_USER_PASSWORD;

if (!url) {
  fail("DATABASE_URL isn't set. Put the owner's connection string from Neon in .env (see .env.example).");
}
if (/app_user/.test(url)) {
  fail("DATABASE_URL is app_user's connection string. Use the owner's (neondb_owner) to run migrations.");
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query(
    `create table if not exists public._migrations (name text primary key, applied_at timestamptz not null default now())`,
  );
  const done = new Set((await client.query(`select name from public._migrations`)).rows.map((r) => r.name));
  const files = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.includes(".generated.")).sort();

  let ran = 0;
  for (const file of files) {
    if (done.has(file)) continue;
    // 0003 grants rights to app_user, so the role has to exist first.
    if (file.startsWith("0003_")) await ensureAppUser();
    await client.query("begin");
    try {
      await client.query(readFileSync(new URL(file, dir), "utf8"));
      await client.query(`insert into public._migrations (name) values ($1)`, [file]);
      await client.query("commit");
    } catch (err) {
      await client.query("rollback");
      fail(`${file} failed, nothing from it was kept: ${err.message}`);
    }
    console.log(`ran ${file}`);
    ran++;
  }
  // A changed password still needs applying when every file has already run.
  if (ran === 0 && appPassword) await ensureAppUser();
  console.log(ran ? `Done: ${ran} migration(s) run.` : "Already up to date.");
} finally {
  await client.end();
}

async function ensureAppUser() {
  const exists = (await client.query(`select 1 from pg_roles where rolname = 'app_user'`)).rowCount > 0;
  if (!appPassword) {
    if (exists) return;
    fail("app_user doesn't exist yet. Set APP_USER_PASSWORD in .env (a long random password) and run this again.");
  }
  if (appPassword.length < 20) fail("APP_USER_PASSWORD is too short. Use at least 20 random characters.");
  // Role names and passwords can't be query parameters, so the password is quoted by pg itself.
  const pw = client.escapeLiteral(appPassword);
  await client.query(exists ? `alter role app_user with login password ${pw}` : `create role app_user with login password ${pw}`);
  console.log(exists ? "app_user password updated" : "app_user created");
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
