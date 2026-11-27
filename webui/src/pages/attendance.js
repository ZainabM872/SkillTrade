import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import NavBar from "../components/NavBar";
import { sessionApi } from "../services/sessions";
import "../styles/attendance.css";

const when = (value) =>
  value ? new Date(value).toLocaleString() : "Not recorded";
export default function SavedAttendance({ sessionId }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const [reason, setReason] = useState(""),
    [dialogError, setDialogError] = useState("");
  const dialog = useRef(null);
  const load = useCallback(async () => {
    const result = await sessionApi(`/api/sessions/${sessionId}/attendance`);
    setData(result);
  }, [sessionId]);
  useEffect(() => {
    let active = true;
    load().catch((problem) => {
      if (active) setError(problem.message);
    });
    const refresh = () =>
      load().catch((problem) => {
        if (active) setError(problem.message);
      });
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [load]);
  async function save(action, body = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    setDialogError("");
    try {
      const result = await sessionApi(
        `/api/sessions/${sessionId}/attendance/${action}`,
        "POST",
        body,
      );
      setData(result);
      setMessage(result.message);
      if (action === "no-show") dialog.current.close();
    } catch (problem) {
      if (action === "no-show") setDialogError(problem.message);
      else setError(problem.message);
    } finally {
      setBusy(false);
    }
  }
  const session = data?.session;
  const partner =
    session?.your_role === "teacher"
      ? session?.learner_name
      : session?.teacher_name;
  const canArrive = session?.status === "confirmed" && session.arrival_open;
  return (
    <div className="attendance-page">
      <NavBar />
      <main className="attendance-main">
        <Link to={session ? `/sessions/${sessionId}` : "/sessions"}>
          ← Back to session details
        </Link>
        <p className="attendance-eyebrow">SHOW UP. LEARN TOGETHER.</p>
        <h1>Session attendance</h1>
        <p className="attendance-subtitle">
          Record your arrival, find your partner, and finish the session
          together.
        </p>
        {error && (
          <p className="attendance-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="attendance-message" role="status">
            {message}
          </p>
        )}
        {!data && !error && <p role="status">Loading saved attendance…</p>}
        {session && (
          <>
            <section className="attendance-summary">
              <div>
                <span>
                  {session.mode === "online" ? "Online" : "In person"}
                </span>
                <h2>{session.title}</h2>
                <p>
                  With {partner} · {when(session.start_time)}
                </p>
                <p>
                  {session.mode === "online"
                    ? "Use the meeting link in your session details."
                    : session.location_name ||
                      "Check the session meeting details."}
                </p>
                {session.instructions && <p>{session.instructions}</p>}
              </div>
              <span className="attendance-badge">{session.status}</span>
            </section>
            <div className="attendance-grid">
              <section className="attendance-card">
                <h2>Find each other</h2>
                <div className="attendance-person">
                  <span className="attendance-avatar">You</span>
                  <div>
                    <strong>Your arrival</strong>
                    <p>
                      {data.own?.arrived_at
                        ? `Saved ${when(data.own.arrived_at)}`
                        : "Not marked yet"}
                    </p>
                  </div>
                  <span className="attendance-badge">
                    {data.own?.arrived_at ? "Arrived" : "Waiting"}
                  </span>
                </div>
                <div className="attendance-person">
                  <span className="attendance-avatar">
                    {partner?.slice(0, 1)}
                  </span>
                  <div>
                    <strong>{partner}</strong>
                    <p>
                      {data.partner?.arrived_at
                        ? `Saved ${when(data.partner.arrived_at)}`
                        : "Your partner has not marked arrival yet."}
                    </p>
                  </div>
                </div>
                {data.own?.met_at && (
                  <p className="attendance-message">
                    You confirmed meeting your partner at{" "}
                    {when(data.own.met_at)}.
                  </p>
                )}
                <div className="attendance-actions">
                  <button
                    disabled={busy || !canArrive || !!data.own?.arrived_at}
                    onClick={() => save("arrival")}
                  >
                    {data.own?.arrived_at ? "Arrival saved" : "Mark my arrival"}
                  </button>
                  <button
                    className="attendance-secondary"
                    disabled={
                      busy ||
                      !canArrive ||
                      !data.own?.arrived_at ||
                      !!data.own?.met_at
                    }
                    onClick={() => save("meetup")}
                  >
                    {data.own?.met_at ? "Meetup saved" : "We found each other"}
                  </button>
                </div>
                <p className="attendance-help">
                  Arrival opens 30 minutes before the scheduled start and closes
                  at the scheduled end. Arrival and meetup confirmations do not
                  transfer points.
                </p>
                <button
                  className="attendance-text-button"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    load().catch((problem) => setError(problem.message));
                  }}
                >
                  Refresh attendance
                </button>
              </section>
              <section className="attendance-card">
                <h2>After your session</h2>
                {session.status === "disputed" ? (
                  <p className="attendance-message">
                    An attendance report is awaiting moderator review.
                    Completion and payment are paused. No automatic reliability
                    penalty is applied.
                  </p>
                ) : session.status === "cancelled" ? (
                  <p>
                    This session is closed. Any confirmed attendance outcome is
                    reflected in reliability.
                  </p>
                ) : (
                  <>
                    <p>
                      After the scheduled end, both people confirm finishing.
                      Teaching rewards and any agreed learning cost are recorded once.
                    </p>
                    <Link
                      className="attendance-link-button"
                      to={`/session-started?sessionId=${sessionId}`}
                    >
                      Go to session completion
                    </Link>
                  </>
                )}
                <div className="attendance-report">
                  <h3>Did the session not take place?</h3>
                  <p>
                    Tell a moderator what happened. They will review the concern
                    before recording a missed session.
                  </p>
                  <button
                    className="attendance-secondary"
                    disabled={
                      busy ||
                      !session.ended ||
                      !["confirmed", "disputed"].includes(session.status)
                    }
                    onClick={() => {
                      setDialogError("");
                      dialog.current.showModal();
                    }}
                  >
                    Report a missed session
                  </button>
                </div>
              </section>
            </div>
          </>
        )}
      </main>
      <dialog
        ref={dialog}
        className="attendance-dialog"
        aria-labelledby="attendance-report-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save("no-show", { reason });
          }}
        >
          <p className="attendance-eyebrow">REQUEST A REVIEW</p>
          <h2 id="attendance-report-title">Report a missed session</h2>
          <p>
            Explain what happened. Reporting pauses payment; it does not
            automatically penalize anyone.
          </p>
          <label htmlFor="attendance-reason">What happened?</label>
          <textarea
            id="attendance-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            required
            minLength={5}
            maxLength={1000}
            disabled={busy}
          />
          {dialogError && (
            <p role="alert" className="attendance-error">
              {dialogError}
            </p>
          )}
          <div className="attendance-actions">
            <button
              type="button"
              className="attendance-secondary"
              disabled={busy}
              onClick={() => dialog.current.close()}
            >
              Keep session unchanged
            </button>
            <button disabled={busy || reason.trim().length < 5}>
              {busy ? "Submitting…" : "Send for review"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
