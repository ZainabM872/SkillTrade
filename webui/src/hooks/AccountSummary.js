import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useRef,
} from "react";
import { useLocation } from "react-router-dom";
import { useOnlineStatus } from "./checkOnlineStatus";

const AccountContext = createContext({
  account: null,
  error: "",
  refresh: async () => {},
});

export function AccountProvider({ children }) {
  const { pathname } = useLocation();
  const requestNumber = useRef(0);
  const [account, setAccount] = useState(null);
  const [error, setError] = useState("");
  const online = useOnlineStatus();
  const refresh = useCallback(async () => {
    const currentRequest = ++requestNumber.current;
    try {
      const response = await fetch("/api/points", {
        credentials: "same-origin",
      });
      const data = await response.json();
      if (currentRequest !== requestNumber.current) return;
      if (response.status === 401) {
        setAccount(null);
        setError("Please log in.");
        return;
      }

      if (!response.ok) {
        setError(data.error || "Could not load your account.");
        return;
      }
      // Older running API previews may not include the role in their points response yet.
      let summary = data.account;
      if (summary && !summary.role) {
        const identity = await fetch("/api/auth/me", {
          credentials: "same-origin",
        });
        if (!identity.ok) return;
        const { user } = await identity.json();
        summary = { ...summary, role: user.role };
      }
      if (currentRequest !== requestNumber.current) return;
      setAccount(
        summary
          ? {
              ...summary,
              point_balance: summary.available_points ?? summary.point_balance,
            }
          : null,
      );
      setError("");
    } catch {
      if (currentRequest === requestNumber.current)
        setError("Could not load your account.");
    }
  }, []);
  const invalidateRequests = useCallback(() => {
    requestNumber.current++;
  }, []);
  useEffect(() => {
    if (["/", "/login", "/signup"].includes(pathname)) {
      setAccount(null);
      setError("");
      return;
    }
    if (!online) return;
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      invalidateRequests();
      window.removeEventListener("focus", refresh);
    };
  }, [pathname, refresh, invalidateRequests, online]);
  return (
    <AccountContext.Provider value={{ account, error, refresh }}>
      {children}
    </AccountContext.Provider>
  );
}
export function useAccountSummary() {
  return useContext(AccountContext);
}
export function accountInitials(account) {
  return (
    account?.name
      ?.split(" ")
      .map((part) => part[0])
      .slice(0, 2)
      .join("") || "…"
  );
}
