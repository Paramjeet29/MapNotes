import { useEffect, useState } from "react";
import { authClient, authErrorMessage, type Account } from "../lib/auth";
import { go } from "../lib/router";
import { Icon } from "./ui";

export function Login({ remembered }: { remembered: Account | null }) {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(remembered?.email ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Where the error came from: an email one shows under the password, a Google one at the top.
  const [errorFrom, setErrorFrom] = useState<"email" | "google">("email");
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
    if (error) {
      setErrorFrom("email");
      setError(authErrorMessage(error));
    } else go("/");
  };

  const google = async () => {
    setError(null);
    setBusy(true);
    // Leaves for Google and comes back to the app once signed in.
    const { error } = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
    if (error) {
      setBusy(false);
      setErrorFrom("google");
      setError(authErrorMessage(error));
    }
  };

  const emailError = error && errorFrom === "email" ? error : null;

  return (
    <main className="login">
      <Graticule />
      <div className="login-card">
        <div>
          <h1>Map Notes</h1>
          <p className="intro">
            {remembered
              ? `Sign in as ${remembered.email} to keep syncing. Signing in with a different account first removes this device's notes.`
              : mode === "sign-in"
                ? "Sign in to keep your map pages on every device you study on, and safe if this one is lost."
                : "Create an account to keep your map pages on every device you study on, and safe if this one is lost."}
          </p>
        </div>

        {error && errorFrom === "google" && (
          <p className="field-error form-error" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </p>
        )}

        <button className="btn" type="button" onClick={google} disabled={busy}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.4-.2-2H12v3.9h6a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-7.9z" />
            <path fill="#34A853" d="M12 23c3 0 5.5-1 7.4-2.7l-3.6-2.8c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2v2.9A11 11 0 0 0 12 23z" />
            <path fill="#FBBC05" d="M5.7 14a6.6 6.6 0 0 1 0-4.2V7H2a11 11 0 0 0 0 9.9z" />
            <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2 7l3.7 2.9C6.6 7.3 9.1 5.4 12 5.4z" />
          </svg>
          Continue with Google
        </button>

        <div className="divider">or use your email</div>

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
              aria-invalid={!!emailError}
              aria-describedby={emailError ? "login-error" : undefined}
            />
          </label>
          {emailError && (
            <p id="login-error" className="field-error" role="alert">
              <Icon name="alert" size={18} />
              {emailError}
            </p>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? "One moment…" : mode === "sign-in" ? "Sign in" : "Create account"}
          </button>
        </form>

        <div className="login-foot">
          {mode === "sign-in" ? "New here?" : "Already have an account?"}
          <button
            className="link"
            onClick={() => {
              setError(null);
              setMode(mode === "sign-in" ? "sign-up" : "sign-in");
            }}
          >
            {mode === "sign-in" ? "Create an account" : "Sign in"}
          </button>
        </div>
      </div>

      <div className="login-after">
        <p>Your notes are also kept on this device, so you can write offline.</p>
        <button className="link" onClick={() => go("/")}>
          Keep using it on this device only
        </button>
      </div>
    </main>
  );
}

/** Lines of latitude and longitude across India, behind the sign-in card. Decoration only. */
function Graticule() {
  const step = 197;
  const rows = [30, 25, 20, 15, 10, 5, 0];
  const cols = [70, 75, 80, 85, 90, 95, 100, 105, 110, 115];
  return (
    <svg className="login-grid" aria-hidden="true">
      {rows.map((lat, i) => (
        <g key={lat}>
          <line x1="0" x2="4000" y1={(i + 1) * step} y2={(i + 1) * step} stroke="#e1e4db" />
          <text x="8" y={(i + 1) * step - 6} fontSize="12" fill="#4a5866">
            {lat}° N
          </text>
        </g>
      ))}
      {cols.map((lon, i) => (
        <g key={lon}>
          <line y1="0" y2="4000" x1={(i + 1) * 137} x2={(i + 1) * 137} stroke="#e1e4db" />
          <text x={(i + 1) * 137 + 4} y="16" fontSize="12" fill="#4a5866">
            {lon}° E
          </text>
        </g>
      ))}
    </svg>
  );
}
