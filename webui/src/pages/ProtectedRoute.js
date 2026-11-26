import React, { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";

export default function ProtectedRoute({ children }) {
  const location = useLocation();
  const [status, setStatus] = useState("loading");
  const [user, setUser] = useState(null);

  useEffect(() => {
    let active = true;

    async function checkSession() {
      try {
        const res = await fetch("/api/auth/me", {
          method: "GET",
          credentials: "include",
          headers: {
            "X-SkillTrade-Request": "1",
          },
        });

        if (!active) return;

        if (!res.ok) {
          setStatus("unauthed");
          return;
        }

        const data = await res.json();
        setUser(data.user || null);
        setStatus("authed");
      } catch {
        if (active) {
          setStatus("unauthed");
        }
      }
    }

    checkSession();
    return () => {
      active = false;
    };
  }, [location.pathname]);

  if (status === "loading") {
    return <div className="auth-loading">Checking session...</div>;
  }

  if (status === "unauthed") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return React.cloneElement(children, { currentUser: user });
}