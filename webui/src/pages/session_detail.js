import { fetchSession, cancelSession, sessionApi } from "../services/sessions";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import styles from "../styles/sessionDetails.module.css";
import PopupStyles from "../styles/cancel_reschedule.module.css";
import NavBar from "../components/NavBar";
import Sparkle from "../styles/icons/Sparkle.svg";
import Cancel from "../styles/icons/Cancel_Button.svg";

const SESSIONS_ROUTE = "/sessions";
const bookingPath = (listingId) => `/booking?listing=${listingId}`;

const ROLE_LABELS = { learning: "Learning", teaching: "Teaching" };
const STATUS_LABELS = {
  confirmed: "Confirmed",
  pending: "Pending",
  requested: "Requested",
  cancelled: "Cancelled",
  completed: "Completed",
};

const TIME_OPTIONS = { hour: "numeric", minute: "2-digit" };

// Style for buttons that can't be used because the session is over
const BLURRED_STYLE = {
  filter: "blur(1px)",
  opacity: 0.5,
  cursor: "not-allowed",
};

// "November 15, 2026 · 11:00 AM–12:00 PM"
function formatWhen(startsAt, endsAt) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const date = start.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const from = start.toLocaleTimeString("en-US", TIME_OPTIONS);
  const to = end.toLocaleTimeString("en-US", TIME_OPTIONS);
  return `${date} · ${from}–${to}`;
}

// "Alex Morgan · ★ 4.9 · 96% reliable" (rating and reliability are skipped if missing)
function formatPersonLine({ name, rating, reliability }) {
  const parts = [name];
  if (rating != null) parts.push(`★ ${rating.toFixed(1)}`);
  if (reliability != null) parts.push(`${reliability}% reliable`);
  return parts.join(" · ");
}

// "Sara Moon" -> "SM"
function getInitials(name = "") {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0].toUpperCase())
    .slice(0, 2)
    .join("");
}

// Function for Modal
// Popup shown for "Reschedule session" and "Cancel session".
// Closes with the X, the Escape key, or a click on the dark background.
function Modal({
  title,
  description,
  actionLabel,
  onAction,
  onClose,
  isBusy = false,
  error = "",
}) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // stop the page scrolling behind the popup
    dialogRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.(); // give focus back to the button that opened the popup
    };
  }, []);

  return (
    <div
      className={PopupStyles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={PopupStyles.modal}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        aria-describedby="modal-description"
        tabIndex={-1}
      >
        <div className={PopupStyles.icon}>
          <img src={Sparkle} alt="" />
        </div>

        <button
          type="button"
          className={PopupStyles.close}
          aria-label="Close"
          onClick={onClose}
        >
          <img src={Cancel} alt="" />
        </button>

        <h2 className={PopupStyles.title} id="modal-title">
          {title}
        </h2>
        <p className={PopupStyles.text} id="modal-description">
          {description}
        </p>

        {error && (
          <p className={PopupStyles.error} role="alert">
            {error}
          </p>
        )}

        <button
          type="button"
          className={PopupStyles.action}
          onClick={onAction}
          disabled={isBusy}
        >
          {actionLabel}
        </button>
      </div>
    </div>
  );
}

const CATEGORY_FALLBACK_IMAGES = {
  music:
    "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=800&q=80",
  art:
    "https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=800&q=80",
  "sports & movement":
    "https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=800&q=80",
  sports:
    "https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=800&q=80",
  "food & drink":
    "https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=800&q=80",
  food:
    "https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=800&q=80",
  languages:
    "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=800&q=80",
  technology:
    "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=800&q=80",
  photography:
    "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=800&q=80",
};

const CATEGORY_ID_FALLBACK_IMAGES = {
  1: CATEGORY_FALLBACK_IMAGES.photography,
  2: CATEGORY_FALLBACK_IMAGES.music,
  3: CATEGORY_FALLBACK_IMAGES.art,
  4: CATEGORY_FALLBACK_IMAGES["sports & movement"],
  5: CATEGORY_FALLBACK_IMAGES["food & drink"],
  6: CATEGORY_FALLBACK_IMAGES.languages,
  7: CATEGORY_FALLBACK_IMAGES.technology,
};

const DEFAULT_SKILL_IMAGE =
  "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=800&q=80";

function getSessionImage(session) {
  const url = typeof session?.imageUrl === "string" ? session.imageUrl.trim() : "";
  if (url) return url;

  const key = (session?.category?.label || session?.category?.id || "")
    .toString()
    .trim()
    .toLowerCase();
  if (key && CATEGORY_FALLBACK_IMAGES[key]) return CATEGORY_FALLBACK_IMAGES[key];

  if (
    session?.categoryId != null &&
    CATEGORY_ID_FALLBACK_IMAGES[Number(session.categoryId)]
  ) {
    return CATEGORY_ID_FALLBACK_IMAGES[Number(session.categoryId)];
  }

  return DEFAULT_SKILL_IMAGE;
}

/* ---------- Page ---------- */

export default function SessionDetails() {
  const { id } = useParams();
  const [session, setSession] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    fetchSession(id)
      .then((data) => !cancelled && setSession(data))
      .catch((err) => !cancelled && setError(err))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <>
      <NavBar />

      <main className={styles.page}>
        <div className={styles.container}>
          {isLoading && <p className={styles.status}>Loading session…</p>}

          {error && (
            <p className={styles.status} role="alert">
              We couldn’t load this session. Refresh the page to try again.
            </p>
          )}

          {!isLoading && !error && !session && (
            <p className={styles.status}>
              We couldn’t find that session.{" "}
              <Link to="/sessions">Back to sessions</Link>
            </p>
          )}

          {session && (
            <SessionContent
              session={session}
              onUpdated={async () => setSession(await fetchSession(id))}
            />
          )}
        </div>
      </main>
    </>
  );
}

function SessionContent({ session, onUpdated }) {
  const {
    listingId,
    title,
    icon,
    role,
    status,
    category,
    otherPerson,
    startsAt,
    endsAt,
    location,
    meetingInstructions,
    durationMinutes,
    points,
  } = session;

  const navigate = useNavigate();
  const [openModal, setOpenModal] = useState(null); // 'reschedule' | 'cancel' | null
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [acceptError, setAcceptError] = useState("");
  const [partnerMeetingLink, setPartnerMeetingLink] = useState("");
  const [accepting, setAccepting] = useState(false);
  const [meetingLink, setMeetingLink] = useState(session.meetingLink || "");

  const bannerImage = getSessionImage(session);

  // Arrival, location sharing, reschedule and cancel only make sense for confirmed sessions.
  const isConfirmed = status === "confirmed";
  const meetupState = {
    session: {
      partner: otherPerson.name,
      firstName: otherPerson.name.split(" ")[0],
      initials: getInitials(otherPerson.name),
      role: role === "teaching" ? "Learner" : "Teacher",
      skill: title,
      placeName: location || "Location to be confirmed",
      mapSubtitle: "Session meeting spot",
      landmark: "Meeting spot",
      mapLabel: "MEETUP",
      durationMinutes,
      points,
      session_id: session.id,
      format: session.mode === "online" ? "Online" : "In person",
      returnPath: `/sessions/${session.id}`,
      sessionId: session.id,
    },
    instructions: meetingInstructions || "Check the session meeting instructions.",
  };
  // A session that has already ended can't be rescheduled or cancelled.
  const isPast = new Date(endsAt) < new Date();
  const hasStarted = new Date(startsAt) <= new Date();
  const canCancel = status === "requested" || (status === "confirmed" && !hasStarted);
  const canChangePlans =
    session.bookingKind !== "swap" &&
    ["confirmed", "requested"].includes(status) &&
    !hasStarted;

  const closeModal = () => {
    if (isCancelling) return; // don't close while the cancellation is being sent
    setOpenModal(null);
    setCancelError("");
  };

  // "Choose date & time": go to the booking page for this session's listing,
  // passing the session's details so the booking page can show them
  const handleReschedule = () => {
    navigate(`${bookingPath(listingId)}&reschedule=${session.id}`, {
      state: {
        rescheduleSessionId: session.id,
        rescheduleSession: {
          title,
          teacherName: session.teacher.name,
          durationMinutes,
          points,
          location,
        },
      },
    });
  };

  // "Confirm cancellation": cancel the session, then go back to the list of sessions
  const handleCancel = async () => {
    setIsCancelling(true);
    setCancelError("");
    try {
      await cancelSession(session.id);
      setOpenModal("cancelled");
    } catch (err) {
      setCancelError("We couldn’t cancel this session. Please try again.");
      setIsCancelling(false);
    }
  };

  return (
    <>
      <header className={styles.headerGrid}>
        <div>
          <p className={styles.eyebrow}>
            {STATUS_LABELS[status] ?? status} · {ROLE_LABELS[role]}
          </p>
          <h1 className={styles.title}>
            {title} with {otherPerson.name}
          </h1>
          <p className={styles.when}>{formatWhen(startsAt, endsAt)}</p>
        </div>
        <Link to="/sessions" className={styles.backLink}>
          ← Back to sessions
        </Link>
      </header>

      <div className={styles.layout}>
        {/* Actions use this saved database session. */}
        <section className={`${styles.card} ${styles.mainCard}`}>
          <div
            className={styles.banner}
            style={{ position: "relative", overflow: "hidden" }}
          >
            <img
              src={bannerImage}
              alt={title}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
              }}
            />
            {icon && <img className={styles.bannerIcon} src={icon} alt="" />}
            <span className={styles.bannerLabel}>{category.label}</span>
          </div>

          <div className={styles.details}>
            <h2 className={styles.sectionTitle}>Your meeting details</h2>
            <p className={styles.location}>
              {location ?? "Location to be confirmed"}
            </p>
            {meetingInstructions && (
              <p className={styles.instructions}>{meetingInstructions}</p>
            )}
            <p className={styles.meta}>
              {formatPersonLine(otherPerson)}
              <br />
              {durationMinutes} minutes ·{" "}
              {session.bookingKind === "community"
                ? "Free community session · No points earned or spent"
                : session.bookingKind === "swap"
                  ? "Skill swap · No points spent"
                  : session.bookingKind === "points"
                    ? `${Number(session.learningCost)} points to learn`
                    : `${points} points (original booking terms)`}
            </p>
          </div>

          {session.linkedSession && (
            <section className="exchange-choice">
              <h2>Linked skill swap</h2>
              <p>
                <b>{session.linkedSession.title}</b> ·{" "}
                {new Date(session.linkedSession.startsAt).toLocaleString()} ·{" "}
                {session.linkedSession.status}
              </p>
              <p>
                You each teach an equal-length lesson. Teaching earns {points} points
                after both participants confirm that lesson. Complete both sides of the
                swap.
              </p>
              <Link to={`/sessions/${session.linkedSession.id}`}>
                View the other lesson
              </Link>
            </section>
          )}
          <div className={styles.actions}>
            {acceptError && <p role="alert">{acceptError}</p>}
            {session.canAccept && (
              <div>
                {session.mode === "online" && (
                  <label>
                    HTTPS meeting link{" "}
                    <input
                      type="url"
                      value={meetingLink}
                      onChange={(event) => setMeetingLink(event.target.value)}
                    />
                  </label>
                )}
                {session.bookingKind === "swap" &&
                  session.linkedSession?.mode === "online" && (
                    <label>
                      HTTPS meeting link for the other lesson{" "}
                      <input
                        type="url"
                        value={partnerMeetingLink}
                        onChange={(event) =>
                          setPartnerMeetingLink(event.target.value)
                        }
                      />
                    </label>
                  )}
                <button
                  className={styles.primaryButton}
                  disabled={accepting}
                  onClick={async () => {
                    setAccepting(true);
                    setAcceptError("");
                    try {
                      await sessionApi(`/api/sessions/${session.id}/accept`, "POST", {
                        ...(session.mode === "online" ? { meetingLink } : {}),
                        ...(session.bookingKind === "swap"
                          ? { partnerMeetingLink }
                          : {}),
                      });
                      await onUpdated();
                    } catch (problem) {
                      setAcceptError(problem.message);
                    } finally {
                      setAccepting(false);
                    }
                  }}
                >
                  {accepting
                    ? "Accepting…"
                    : session.bookingKind === "swap"
                      ? "Accept both swap lessons"
                      : "Accept session request"}
                </button>
              </div>
            )}
            {["confirmed", "completed", "disputed", "cancelled"].includes(status) && (
              <Link
                className={styles.secondaryButton}
                to={`/arrived?sessionId=${session.id}`}
              >
                Attendance details
              </Link>
            )}
            {isConfirmed && (
              <Link
                className={styles.primaryButton}
                to={`/session-started?sessionId=${session.id}`}
              >
                {session.bookingKind === "community"
                  ? "Complete community session"
                  : "Complete session & points"}
              </Link>
            )}
            {session.meetingLink && (
              <a
                className={styles.secondaryButton}
                href={session.meetingLink}
                target="_blank"
                rel="noreferrer"
              >
                Join online session
              </a>
            )}
            <button
              type="button"
              className={styles.primaryButton}
              disabled={!isConfirmed}
              onClick={() =>
                navigate(`/arrived?sessionId=${session.id}`, {
                  state: { ...meetupState, hasArrived: true },
                })
              }
            >
              I’ve arrived
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={!isConfirmed}
              onClick={() => navigate("/location-shared", { state: meetupState })}
            >
              Share location
            </button>
            {status === "completed" && (
              <Link
                className={styles.primaryButton}
                to="/rate-session"
                state={{
                  ...meetupState,
                  finished: true,
                  ratingReturnPath: `/sessions/${session.id}`,
                }}
              >
                Rate this session
              </Link>
            )}
          </div>
        </section>

        <aside className={`${styles.card} ${styles.sideCard}`}>
          <h2 className={styles.sideTitle}>Keep your plans up to date</h2>
          <p className={styles.sideText}>
            {status === "requested" && hasStarted
              ? "This request was never accepted. You can cancel it to release any reserved points."
              : hasStarted
                ? "This session has started, so it can no longer be rescheduled or cancelled. Use attendance reporting if there is a problem."
                : "Need to make a change? Let your learning partner know as early as possible."}
          </p>

          <div className={styles.sideActions}>
            {session.bookingKind === "swap" && (
              <p>
                Need different times? Cancel an unstarted swap and propose both
                lessons again. For a swap already underway, contact support.
              </p>
            )}
            <button
              type="button"
              className={styles.secondaryButton}
              style={isPast ? BLURRED_STYLE : undefined}
              disabled={!canChangePlans || !listingId}
              onClick={() => setOpenModal("reschedule")}
            >
              Reschedule session
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              style={!canCancel ? BLURRED_STYLE : undefined}
              disabled={!canCancel}
              onClick={() => setOpenModal("cancel")}
            >
              Cancel session
            </button>
            <Link
              to={`/community?type=listing&id=${listingId}`}
              className={styles.secondaryButton}
            >
              Report listing
            </Link>
          </div>

          <a className={styles.textLink} href="/reliability-faq">
            How reliability works ↗
          </a>
        </aside>
      </div>

      {openModal === "reschedule" && (
        <Modal
          title="Choose a new time"
          description="Review available dates and times, then send your updated session request."
          actionLabel="Choose date & time"
          onAction={handleReschedule}
          onClose={closeModal}
        />
      )}

      {openModal === "cancel" && (
        <Modal
          title="Cancel this session?"
          description="An unstarted swap cancels both lessons. For a points booking, the reserved points become available again. No completed lesson is refunded here."
          actionLabel={isCancelling ? "Cancelling…" : "Confirm cancellation"}
          onAction={handleCancel}
          onClose={closeModal}
          isBusy={isCancelling}
          error={cancelError}
        />
      )}
      {openModal === "cancelled" && (
        <Modal
          title="Session cancelled"
          description="Your learning partner has been notified. The cancelled session is in Past sessions."
          actionLabel="Back to sessions"
          onAction={() => navigate(SESSIONS_ROUTE)}
          onClose={() => navigate(SESSIONS_ROUTE)}
        />
      )}
    </>
  );
}