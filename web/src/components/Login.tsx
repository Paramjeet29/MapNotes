import { useEffect, useState } from "react";
import { authClient, authErrorMessage, type Account } from "../lib/auth";
import { go } from "../lib/router";

export function Login({ remembered }: { remembered: Account | null }) {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(remembered?.email ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Sign in · Map Notes";
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { error } =
      mode === "sign-in"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: name.trim() || email.split("@")[0] });
    setBusy(false);
    if (error) setError(authErrorMessage(error));
    else go("/");
  };

  const google = async () => {
    setError(null);
    setBusy(true);
    // Leaves for Google and comes back to the app once signed in.
    const { error } = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
    if (error) {
      setBusy(false);
      setError(authErrorMessage(error));
    }
  };

  return (
    <main className="login">
      <div className="login-card">
        <img src="/icons/icon-192.png" alt="" width={40} height={40} style={{ borderRadius: 10 }} />
        <h1>{mode === "sign-in" ? "Sign in to sync" : "Create your account"}</h1>
        <p>
          {remembered
            ? `Sign in as ${remembered.email} to keep syncing. Signing in with a different account first removes this device's notes.`
            : "Your notes go to your account, so they're on every device and safe if this one is lost."}
        </p>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button className="btn full" onClick={google} disabled={busy}>
          Continue with Google
        </button>

        <div className="divider">or with email</div>

        <form onSubmit={submit}>
          {mode === "sign-up" && (
            <label className="field">
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
            </label>
          )}
          <label className="field">
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <label className="field">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              minLength={mode === "sign-up" ? 10 : undefined}
              required
            />
          </label>
          <button className="btn btn-primary full" type="submit" disabled={busy}>
            {busy ? "One moment…" : mode === "sign-in" ? "Sign in" : "Create account"}
          </button>
        </form>

        <div className="login-foot">
          {mode === "sign-in" ? (
            <>
              New here?{" "}
              <button className="link" onClick={() => setMode("sign-up")}>
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button className="link" onClick={() => setMode("sign-in")}>
                Sign in
              </button>
            </>
          )}
          <div style={{ marginTop: 10 }}>
            <button className="link" onClick={() => go("/")}>
              Keep using it on this device only
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
