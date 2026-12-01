// Worker entry. Only the default export lives here: Workers treat every named export of
// this file as a handler, so the app itself is built in app.ts.
import type { Pool } from "pg";
import { createApp } from "./app";
import { getAuth, type AuthLike } from "./auth";
import { getPool } from "./db";

export default createApp({
  getPool,
  getAuth: (env, pool) => getAuth(env, pool as unknown as Pool) as unknown as AuthLike,
});
