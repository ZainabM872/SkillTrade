import { createContext, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAccountSummary } from "../hooks/AccountSummary";
import { useOnlineStatus } from "../hooks/checkOnlineStatus";

const CurrentUser = createContext(null);

export function getUserInitials(name) {
  const parts = name.trim().split(/\s+/);
  const firstInitial = Array.from(parts[0])[0].toLocaleUpperCase();
  const lastInitial =
    parts.length > 1
      ? Array.from(parts[parts.length - 1])[0].toLocaleUpperCase()
      : "";
  return `${firstInitial}${lastInitial}`;
}

export function CurrentUserProvider({ children }) {
  const [user, setUser] = useState(null);
  const { account } = useAccountSummary();
  const { pathname } = useLocation();
  const online = useOnlineStatus();

  useEffect(() => {
    if (!online) return;

    let active = true;

    async function loadCurrentUser() {
      try {
        const response = await fetch("/api/auth/me", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (response.status === 401) {
          if (active) setUser(null);
          return;
        }
        if (!response.ok) {
          throw new Error(
            `Could not load signed-in user (${response.status}).`,
          );
        }

        const data = await response.json();
        const currentUser = data?.user;
        if (
          typeof currentUser?.name !== "string" ||
          !currentUser.name.trim() ||
          typeof currentUser.email !== "string" ||
          !Number.isFinite(currentUser.points) ||
          currentUser.points < 0
        ) {
          throw new Error("The signed-in user response is incomplete.");
        }
        if (active) setUser(currentUser);
      } catch (error) {
        if (active) {
          console.error("Could not load the signed-in user:", error);
        }
      }
    }

    loadCurrentUser();
    return () => {
      active = false;
    };
  }, [pathname, online]);

  // Completion refreshes AccountSummary immediately, so every page sees the
  // same decimal balance without waiting for a route change.
  const current =
    user && account && String(user.userId) === String(account.user_id)
      ? {
          ...user,
          points: Number(account.point_balance),
          role: account.role || user.role,
        }
      : user;
  return (
    <CurrentUser.Provider value={current}>{children}</CurrentUser.Provider>
  );
}

export function useCurrentUser() {
  return useContext(CurrentUser);
}
