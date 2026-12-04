import React, { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";

let lastUser = null;

export default function ProtectedRoute({ children }) {
  const location = useLocation();
  const [status, setStatus] = useState(lastUser ? "authed" : "loading");
  const [user, setUser] = useState(lastUser);

  useEffect(() => {
    console.log("ProtectedRoute:", location.pathname, status);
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

        if (res.status === 401) {
          lastUser = null;
          setUser(null);
          setStatus("unauthed");
          return;
        }

        if (!res.ok) {
          setStatus(lastUser ? "authed" : "offline");
          return;
        }

        const data = await res.json();
        lastUser = data.user || null;
        setUser(lastUser);
        setStatus(lastUser ? "authed" : "unauthed");
      } catch {
        if (active) {
          setStatus(lastUser ? "authed" : "offline");
        }
      }
    }

    checkSession();
    return () => {
      active = false;
    };
  }, [location.pathname], status);

  if (status === "loading") {
    return <div className="auth-loading">Checking session...</div>;
  }

  if (status === "unauthed") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (status === "offline") {
    return (
      <div className="auth-loading">
        Can’t reach SkillTrade right now. Check your connection.
      </div>
    );
  }

  return React.cloneElement(children, { currentUser: user });
}
