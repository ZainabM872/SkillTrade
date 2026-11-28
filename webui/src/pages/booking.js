import ExchangeChoice from '../components/ExchangeChoice';
import { sessionApi } from "../services/sessions";
import React, { useState, useRef, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import styles from "../styles/booking.module.css";
import NavBar from "../components/NavBar";
import PopupStyles from "../styles/cancel_reschedule.module.css";
import Sparkle from "../styles/icons/Sparkle.svg";
import Cancel from "../styles/icons/Cancel_Button.svg";


const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const now = new Date();
const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);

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

export default function Booking() {
  const [listings, setListings] = useState([]);
  const [searchParams] = useSearchParams();
  const listingId = searchParams.get('listing');
  const rescheduleId = searchParams.get('reschedule');
  const [bookingKind, setBookingKind] = useState('points');
  const [returnLesson, setReturnLesson] = useState(null);
  const [bookingOptions, setBookingOptions] = useState(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [mode, setMode] = useState('');
  const [locationId, setLocationId] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listingError, setListingError] = useState('');

  useEffect(() => {
    if (!listingId) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setListingError('');
    setListings([]);

    async function loadListings() {
      try {
        const response = await fetch('/api/listings', {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) throw new Error('Could not load listings.');
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Invalid listings response.");
        setListings(data);
        setLoading(false);
      } catch (error) {
        if (error.name !== 'AbortError') {
          setListingError('Could not load skills. Please refresh and try again.');
          setLoading(false);
        }
      }
    }

    loadListings();
    return () => controller.abort();
  }, [listingId]);

  const listing = listings.find((item) => String(item.listing_id) === listingId);

  const [openModal, setOpenModal] = useState(null);
  const [cancelError, setCancelError] = useState("");
  // Which month the calendar is currently showing
  const navigate = useNavigate();
  const [view, setView] = useState({
    year: startOfToday.getFullYear(),
    month: startOfToday.getMonth(),
  });
  // The date the user picked (can be in a different month than the one shown)
  const [selected, setSelected] = useState({
    year: startOfToday.getFullYear(),
    month: startOfToday.getMonth(),
    day: startOfToday.getDate(),
  });
  const [selectedTime, setSelectedTime] = useState("");

  const selectedDate = `${selected.year}-${String(selected.month + 1).padStart(2,'0')}-${String(selected.day).padStart(2,'0')}`;
  useEffect(() => {
    if (!listingId) return;
    let cancelled = false;
    setSlotsLoading(true); setCancelError(''); setSelectedTime(''); setBookingOptions(null);
    sessionApi(`/api/listings/${listingId}/booking-options?date=${selectedDate}${rescheduleId ? `&reschedule=${rescheduleId}` : ''}`)
      .then(data => { if (!cancelled) { setBookingOptions(data); setMode(data.listing.session_mode === 'online' ? 'online' : 'in_person'); setLocationId(''); } })
      .catch(problem => { if (!cancelled) setCancelError(problem.message); })
      .finally(() => { if (!cancelled) setSlotsLoading(false); });
    return () => { cancelled = true; };
  }, [listingId, selectedDate, rescheduleId]);
  const requestKind = bookingOptions?.listing.is_community ? 'community' : bookingKind;
  const availableTimes = (bookingOptions?.slots || []).map(slot => ({
    value: slot.start_time, label: new Date(slot.start_time).toLocaleTimeString([], {hour:'numeric',minute:'2-digit',timeZone:bookingOptions.timezone})
  }));
  // Explain the next required step instead of leaving a disabled button unexplained.
  let requestHelp = '';
  if (loading || slotsLoading) requestHelp = 'Loading available session details…';
  else if (!bookingOptions || listingError || cancelError) requestHelp = 'Check the booking details above before continuing.';
  else if (!availableTimes.length) requestHelp = 'Choose another date: there are no available times on this date.';
  else if (!selectedTime) requestHelp = 'Select an available time to continue.';
  else if (mode === 'in_person' && !locationId) requestHelp = 'Choose an approved meeting place to continue.';
  else if (!rescheduleId && requestKind === 'swap' && !returnLesson) requestHelp = 'Complete your return lesson details to propose this swap.';
  else if (!rescheduleId && requestKind === 'points' && Number(bookingOptions.availablePoints)<Number(bookingOptions.learningCost)) requestHelp = 'You need more points for this booking. You can choose a skill swap instead.';

  async function saveBooking() {
    if (saving) return;
    setSaving(true); setCancelError('');
    try {
      const details = {startTime:selectedTime,mode,locationId:mode === 'in_person' ? locationId : null};
      const result = await sessionApi(rescheduleId ? `/api/sessions/${rescheduleId}/reschedule` : '/api/sessions', 'POST', rescheduleId ? details : {...details,listingId,bookingKind:requestKind,...(requestKind === 'swap' ? {returnLesson} : {})});
      navigate(`/sessions/${result.session_id}`);
    } catch(problem) { setCancelError(problem.message); }
    finally { setSaving(false); }
  }
  const viewLabel = `${monthNames[view.month]} ${view.year}`;
  const selectedLabel = `${monthNames[selected.month]} ${selected.day}, ${selected.year}`;

  // Build the grid for the month being viewed
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
  const blanks = (new Date(view.year, view.month, 1).getDay() + 6) % 7;
  const dates = Array.from({ length: daysInMonth }, (_, index) => index + 1);

  // Don't allow browsing to months that were in the past
  const canGoBack = new Date(view.year, view.month, 1) > startOfThisMonth;

  const changeMonth = (delta) => {
    setView(({ year, month }) => {
      const next = new Date(year, month + delta, 1); // handles Dec -> Jan rollover
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const selectDate = (day) => {
    setSelected({ year: view.year, month: view.month, day });
    setSelectedTime("");
  };

  const closeModal = () => {
    setOpenModal(null);
    setCancelError("");
  };

  return (
    <div className={styles.mainContainer}>
      <NavBar />
      <div className={styles.headerDivider} />
      <span className={styles.sectionEyebrow}>LEARN SOMETHING NEW</span>
      <span className={styles.pageTitle}>Book your session</span>
      <span className={styles.pageDescription}>
        Choose a date and an available time. You’ll review the meeting details
        before sending.
      </span>
      <div className={styles.contentRow}>
        <div className={styles.bookingCard}>
          <div className={styles.calendarHeader}>
            <div className={styles.monthNav}>
              <span className={styles.calendarMonth}>{viewLabel}</span>
              <button
                className={styles.monthArrow}
                type="button"
                aria-label="Previous month"
                disabled={!canGoBack}
                onClick={() => changeMonth(-1)}
              >
                ‹
              </button>
              <button
                className={styles.monthArrow}
                type="button"
                aria-label="Next month"
                onClick={() => changeMonth(1)}
              >
                ›
              </button>
            </div>
            <span className={styles.currentDate}>
              Selected · {selectedLabel}
            </span>
          </div>
          <div className={styles.calendarControls}>
            {weekdays.map((weekday) => (
              <span className={styles.calendarWeekday} key={weekday}>
                {weekday}
              </span>
            ))}
          </div>
          <div className={styles.dateGrid} aria-label={`${viewLabel} dates`}>
            {Array.from({ length: blanks }, (_, i) => (
              <span key={`blank-${i}`} aria-hidden="true" />
            ))}
            {dates.map((day) => {
              const isPast =
                new Date(view.year, view.month, day) < startOfToday;
              const isSelected =
                day === selected.day &&
                view.month === selected.month &&
                view.year === selected.year;

              return (
                <button
                  className={`${styles.dateButton} ${
                    isSelected ? styles.isSelected : ""
                  }`}
                  type="button"
                  key={day}
                  disabled={isPast}
                  aria-label={`${monthNames[view.month]} ${day}, ${view.year}`}
                  aria-pressed={isSelected}
                  onClick={() => selectDate(day)}
                >
                  {day}
                </button>
              );
            })}
          </div>
          <span className={styles.availableTimes}>Available times</span>
          <p>{slotsLoading ? "Loading availability…" : bookingOptions ? `Times shown in ${bookingOptions.timezone}` : ""}</p>
          {!slotsLoading && bookingOptions && !availableTimes.length && <p>No available times on this date. Try another date.</p>}
          {cancelError && !openModal && <p role="alert">{cancelError} <Link to="/login">Log in</Link></p>}
          <div className={styles.timeGrid} aria-label="Available session times">
            {availableTimes.map((time) => {
              const isSelected = time.value === selectedTime;

              return (
                <button
                  className={`${styles.timeButton} ${
                    isSelected ? styles.isSelected : ""
                  }`}
                  type="button"
                  key={time.value}
                  disabled={saving || slotsLoading}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedTime(time.value)}
                >
                  {time.label}

                </button>
              );
            })}
          </div>
        </div>
        <div className={styles.summaryCard}>
          {loading && <p role="status" style={{ fontSize: 14, margin: 32 }}>Loading skill...</p>}
          {listingError && <p role="alert" style={{ fontSize: 14, margin: 32 }}>{listingError}</p>}
          {!loading && !listingError && !listing && (
            <p style={{ fontSize: 14, margin: 32 }}>{listingId ? 'This skill is no longer available.' : 'Choose a skill from Explore to book a session.'} <Link to="/explore">Explore skills</Link></p>
          )}
          <span className={styles.skillName}>{listing?.title}</span>
          <span className={styles.instructorName}>{listing?.teacher_name}</span>

          <span className={`${styles.summaryLabel} ${styles.firstLabel}`}>
            Selected date
          </span>
          <div className={styles.summaryField}>
            <span className={styles.summaryValue}>{selectedLabel}</span>
          </div>

          <span className={styles.summaryLabel}>Selected time</span>
          <div className={styles.summaryField}>
            <span className={styles.summaryValue}>{availableTimes.find(time => time.value === selectedTime)?.label || "Choose an available time"}</span>
          </div>

          <span className={styles.summaryLabel}>Meeting location</span>
          <div className={styles.summaryField}>
            <div style={{width:'100%'}}>
              {bookingOptions?.listing.session_mode === 'both' && <label>Format <select value={mode} onChange={event => setMode(event.target.value)}><option value="in_person">In person</option><option value="online">Online</option></select></label>}
              {mode === 'online' ? <span>Online · meeting link provided on acceptance</span> : <label>Approved meeting place <select value={locationId} onChange={event => setLocationId(event.target.value)}><option value="">Choose a location</option>{bookingOptions?.locations.map(place => <option key={place.location_id} value={place.location_id}>{place.location_name}</option>)}</select></label>}
            </div>
          </div>

          {!rescheduleId && bookingOptions?.listing.is_community && <section className="exchange-choice"><h2>Free community session</h2><p>No points needed and no return lesson owed. Neither you nor the teacher earns or spends points.</p></section>}
          {!rescheduleId && bookingOptions && !bookingOptions.listing.is_community && <ExchangeChoice listingId={listingId} options={bookingOptions} kind={bookingKind} onKindChange={setBookingKind} onReturnChange={setReturnLesson} />}
          <span className={styles.sessionDetails}>{listing && (rescheduleId ? `${listing.duration_minutes} minutes · Your agreed exchange terms stay the same` : `${listing.duration_minutes} minutes · Teacher earns ${listing.is_community ? 0 : Number(listing.point_cost)} points`)}</span>
          <div className={styles.requestAction}>
            <button
              type="button"
              className={styles.requestButton}
              aria-describedby={requestHelp ? "booking-request-help" : undefined}
              disabled={(!rescheduleId && requestKind === 'points' && bookingOptions && Number(bookingOptions.availablePoints)<Number(bookingOptions.learningCost)) || (!rescheduleId && requestKind === 'swap' && !returnLesson) || !listing || loading || !!listingError || slotsLoading || !selectedTime || (mode === "in_person" && !locationId) || saving}
              onClick={() => setOpenModal("request")}
            >
              Request session
            </button>
            {requestHelp && <p id="booking-request-help" aria-live="polite">{requestHelp}</p>}
          </div>

          <Link className={styles.backLink} to="/explore">← Back to Explore</Link>
          {listing && <Link className={styles.backLink} to={`/community?type=listing&id=${listingId}`}>Report listing</Link>}
        </div>

        {openModal === "request" && (
          <Modal
            title={requestKind === 'swap' && !rescheduleId ? "Review your skill swap" : "Review your request"}
            description={rescheduleId ? "Send the updated time for your partner to accept. Your agreed exchange terms stay the same." : requestKind === 'community' ? 'Book this free community session. No points are reserved or spent, and no return lesson is required.' : requestKind === 'swap' ? "Send both proposed lessons to your partner. You will each teach the same amount of time. Neither person spends points." : `Reserve ${bookingOptions?.learningCost} points for this learning-only session. They are spent only after both people confirm completion. Your teacher earns ${listing?.point_cost} points.`}
            actionLabel={saving ? "Saving…" : "Send request"}
            onAction={saveBooking}
            onClose={closeModal}
            error={cancelError}
            isBusy={saving}
          />
        )}
      </div>
      <span className={styles.bookingNotice}>
        Availability and bookings are saved to your account. Free community sessions need no points. Standard sessions offer a skill swap or learning-only booking at 30 points per hour.
      </span>
    </div>
  );
}
