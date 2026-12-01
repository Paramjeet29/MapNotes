import { createAuthClient } from "better-auth/react";

// Same origin as the app, so this talks to /api/auth and the session cookie
// (httpOnly: page scripts can't read it) just works, iPad Safari included.
export const authClient = createAuthClient();

// The last signed-in account, remembered on the device so the app knows to keep
// syncing (and whose notes these are) even when it opens offline.
const KEY = "mapnotes:account";

export type Account = { id: string; email: string; name: string };

export function rememberedAccount(): Account | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

export function rememberAccount(a: Account | null) {
  if (a) localStorage.setItem(KEY, JSON.stringify(a));
  else localStorage.removeItem(KEY);
}

/** Better Auth error codes → plain sentences. */
export function authErrorMessage(err: { code?: string; status?: number; message?: string } | null) {
  if (!err) return "Something went wrong. Please try again.";
  if (err.status === 429) return "Too many tries. Wait a minute, then try again.";
  switch (err.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password don't match.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "There's already an account with that email. Sign in instead.";
    case "PASSWORD_TOO_SHORT":
      return "Use at least 10 characters for the password.";
    case "INVALID_EMAIL":
      return "That email doesn't look right.";
    case "PROVIDER_NOT_FOUND":
      return "Google sign-in isn't set up yet. Use email and password.";
  }
  if (!navigator.onLine) return "You're offline. Connect to the internet to sign in.";
  return err.message || "Something went wrong. Please try again.";
}
