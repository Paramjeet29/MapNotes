// Only for the Better Auth CLI (`npm run auth:generate`), which prints the SQL for the
// auth tables of the installed Better Auth version. The Worker never imports this file.
// Needs DATABASE_URL (a Neon dev branch) in .env.
import { betterAuth } from "better-auth";
import { Pool } from "pg";
import { authOptions } from "./auth";

export const auth = betterAuth({
  ...authOptions({
    BETTER_AUTH_URL: "http://localhost:8787",
    BETTER_AUTH_SECRET: "only-used-to-generate-sql-not-a-real-secret",
    GOOGLE_CLIENT_ID: "unused",
    GOOGLE_CLIENT_SECRET: "unused",
  }),
  database: new Pool({ connectionString: process.env.DATABASE_URL }),
});
