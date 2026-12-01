import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Home } from "./components/Home";
import { Login } from "./components/Login";
import { Toasts } from "./components/ui";
import { authClient, rememberAccount, rememberedAccount, type Account } from "./lib/auth";
import { loadPlaces, type Place } from "./lib/places";
import { go, useRoute } from "./lib/router";
import { clearDevice } from "./lib/storage";
import { onSyncStatus, setSyncEnabled, syncNow, syncStatus, unsyncedCount, type SyncStatus } from "./lib/sync";

// The editor (Excalidraw) is the heavy part; the home screen opens without it.
const MapPage = lazy(() => import("./components/MapPage"));

export function App() {
  const route = useRoute();
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [placesError, setPlacesError] = useState(false);
  const [account, setAccount] = useState<Account | null>(rememberedAccount);
  const [sync, setSync] = useState<SyncStatus>(syncStatus);
  const session = authClient.useSession();

  useEffect(() => onSyncStatus(setSync), []);

  useEffect(() => {
    let tries = 0;
    const get = () =>
      loadPlaces()
        .then((p) => {
          setPlaces(p);
          setPlacesError(false);
        })
        .catch(() => {
          setPlacesError(true);
          if (++tries < 3) setTimeout(get, 3000);
        });
    get();
    window.addEventListener("online", get);
    return () => window.removeEventListener("online", get);
  }, []);

  // Keep the device in step with the session.
  useEffect(() => {
    if (session.isPending) return;
    const user = session.data?.user;
    if (user) {
      const remembered = rememberedAccount();
      const next = { id: user.id, email: user.email, name: user.name };
      void (async () => {
        // Another account's notes must never be sent to this one.
        if (remembered && remembered.id !== user.id) await clearDevice();
        rememberAccount(next);
        setAccount(next);
        setSyncEnabled(true);
      })();
    } else if (session.error) {
      // Offline or the server is unreachable: keep the remembered account and try later.
      if (rememberedAccount()) setSyncEnabled(true);
    } else {
      // The server says no session. A remembered account means it ended (expired or
      // signed out elsewhere): keep the notes and show "Sign in again to sync".
      setSyncEnabled(false);
      if (rememberedAccount()) setSync({ state: "signed-out" });
    }
  }, [session.isPending, session.data, session.error]);

  const onSignOut = useCallback(async () => {
    await syncNow().catch(() => {});
    await authClient.signOut().catch(() => {});
    setSyncEnabled(false);
    rememberAccount(null);
    setAccount(null);
    await clearDevice();
    go("/");
  }, []);

  return (
    <>
      {route.name === "home" && (
        <Home
          places={places}
          placesError={placesError}
          account={account}
          sync={sync}
          onSignOut={onSignOut}
          unsynced={unsyncedCount}
        />
      )}
      {route.name === "login" && <Login remembered={account} />}
      {route.name === "page" && (
        <Suspense fallback={<div className="center-msg">Opening the editor…</div>}>
          <MapPage placeId={route.placeId} places={places} placesError={placesError} />
        </Suspense>
      )}
      <Toasts />
    </>
  );
}
