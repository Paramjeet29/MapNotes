import { Pool } from "pg";

/** The little of pg's Pool the API uses, so tests can hand in PGlite instead. */
export type Db = {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[] }>;
  end(): Promise<void>;
};

// A new pool per request is cheap: Hyperdrive keeps the real connections to Neon.
// Every query passes values as $1, $2… parameters, never by building SQL strings.
export function getPool(env: Env): Pool {
  return new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 3 });
}
