import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { sessionApi } from "../services/sessions";
import styles from "../styles/notifications.module.css";
import NavBar from "../components/NavBar";

export default function Notifications() {
  const [notifications, setNotifications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    sessionApi("/api/notifications")
      .then((data) => {
        if (!Array.isArray(data.notifications)) {
          throw new Error("Invalid notifications response.");
        }
        if (!cancelled) setNotifications(data.notifications);
      })
      .catch((err) => !cancelled && setError(err))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <NavBar />

      <main className={styles.page}>
        <div className={styles.container}>
          <header className={styles.header}>
            <p className={styles.eyebrow}>Your SkillTrade updates</p>
            <h1 className={styles.title}>Notifications</h1>
            <p className={styles.subtitle}>
              Stay up to date with your sessions and listings.
            </p>
          </header>

          <section aria-live="polite" aria-busy={isLoading}>
            {isLoading && (
              <p className={styles.status}>Loading your notifications…</p>
            )}

            {error && (
              <p className={styles.status} role="alert">
                We couldn’t load your notifications. Refresh the page to try
                again.
              </p>
            )}

            {!isLoading && !error && notifications.length === 0 && (
              <p className={styles.status}>
                You’re all caught up. New updates will show up here.
              </p>
            )}

            {notifications.length > 0 && (
              <ul className={styles.list}>
                {notifications.map(
                  ({ notification_id, type, message, session_id }) => (
                    <li key={notification_id}>
                      <article className={styles.card}>
                        <div className={styles.text}>
                          <h2 className={styles.cardTitle}>
                            {type === "session_cancelled" ? "Session cancelled" : "SkillTrade update"}
                          </h2>
                          <p className={styles.cardMessage}>{message}</p>
                        </div>
                        {session_id && (
                          <Link to={`/sessions/${session_id}`} className={styles.actionButton}>
                            View session
                          </Link>
                        )}
                      </article>
                    </li>
                  ),
                )}
              </ul>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
