import { betterAuth, type BetterAuthOptions } from "better-auth";
import type { Pool } from "pg";

type AuthEnv = Pick<
  Env,
  "BETTER_AUTH_URL" | "BETTER_AUTH_SECRET" | "TRUSTED_ORIGINS" | "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET"
>;

/** Everything but the database, shared with auth.cli.ts so the generated SQL matches. */
export function authOptions(env: AuthEnv): BetterAuthOptions {
  const extraOrigins = (env.TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  // Google is optional: with no client id set, only email and password sign-in is offered.
  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {};

  return {
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    // Requests from any other site are refused.
    trustedOrigins: [env.BETTER_AUTH_URL, ...extraOrigins],
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128 },
    socialProviders: google,
    session: {
      expiresIn: 60 * 60 * 24 * 30, // stay signed in for 30 days
      updateAge: 60 * 60 * 24, // and push that out at most once a day
    },
    // Kept in the database: memory isn't shared between Worker instances.
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      // The visitor's real address, as Cloudflare sees it.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
  };
}

// Workers have no long-lived process, so the auth object is built per request.
export function getAuth(env: Env, pool: Pool) {
  return betterAuth({ ...authOptions(env), database: pool });
}

/** The two things the API needs from Better Auth (tests swap in a fake). */
export type AuthLike = {
  handler(request: Request): Promise<Response>;
  api: { getSession(opts: { headers: Headers }): Promise<{ user: { id: string } } | null> };
};
