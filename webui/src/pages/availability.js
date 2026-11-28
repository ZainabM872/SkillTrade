import { normalizeAvailability } from '../services/availability';

import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import styles from '../styles/availability.module.css';
import NavBar from '../components/NavBar';

// Temporary data (replace with backend response)
const MOCK_CURRENT_USER = { id: 'usr_001', name: 'Sara Moon' };

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DURATIONS = [30, 60, 90];
const POINTS_PER_HOUR = 15;

const DEFAULT_HINT = 'Select your days and add at least one availability interval.';

const NEXT_ROUTE = '/teach/meeting-details';

// Calculate the points
function getPoints(minutes) {
  const points = (minutes / 60) * POINTS_PER_HOUR;
  return Number.isInteger(points) ? points : points.toFixed(1);
}

// "14:00" -> "2:00 PM"
function formatTime(value) {
  return new Date(`1970-01-01T${value}`).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function Availability({ currentUser = MOCK_CURRENT_USER }) {
  const navigate = useNavigate();
  const location = useLocation();

  const {
    skill = null,
    duration: existingDuration,
    availability: existingAvailability,
    meetingLocations
  } = location.state ?? {};

  // Restore existing values when editing.
  // Otherwise, use the default values for a new listing.
  const [duration, setDuration] = useState(
    existingDuration ?? 60
  );

  const [availability, setAvailability] = useState(
    normalizeAvailability(existingAvailability, existingDuration ?? 60)
  );

  // Automatically select days that already have saved availability
  const [selectedDays, setSelectedDays] = useState(() =>
    DAYS.filter((day) => existingAvailability?.[day]?.length > 0)
  );

  const [isEditingTimes, setIsEditingTimes] = useState(false);
  const [newStartTime, setNewStartTime] = useState('');
  const [newEndTime, setNewEndTime] = useState('');
  const [showPointsHelp, setShowPointsHelp] = useState(false);
  const [message, setMessage] = useState('');

  // Selected days in week order (Mon to Sun)
  const selectedList = DAYS.filter((day) => selectedDays.includes(day));

  const toggleDay = (day) => {
    setSelectedDays((prev) =>
      prev.includes(day)
        ? prev.filter((d) => d !== day)
        : [...prev, day]
    );

    setMessage('');
  };

  const toggleTimesEditor = () => {
    if (selectedList.length === 0) {
      setMessage('Select at least one day first.');
      return;
    }

    setMessage('');
    setIsEditingTimes((open) => !open);
  };

  // Adds the chosen availability interval to every selected day.
  const saveInterval = () => {
    if (!newStartTime || !newEndTime) {
      setMessage('Pick both a start time and an end time.');
      return;
    }

    if (newStartTime >= newEndTime) {
      setMessage('The end time must be later than the start time.');
      return;
    }

    setAvailability((prev) => {
      const next = { ...prev };

      selectedList.forEach((day) => {
        const intervals = next[day] ?? [];

        const alreadyExists = intervals.some(
          (interval) =>
            interval.start_time === newStartTime &&
            interval.end_time === newEndTime
        );

        if (!alreadyExists) {
          next[day] = [
            ...intervals,
            {
              start_time: newStartTime,
              end_time: newEndTime,
            },
          ].sort((a, b) => a.start_time.localeCompare(b.start_time));
        }
      });

      return next;
    });

    setNewStartTime('');
    setNewEndTime('');
    setMessage('');
  };

  const removeInterval = (day, intervalToRemove) => {
    setAvailability((prev) => ({
      ...prev,
      [day]: (prev[day] ?? []).filter(
        (interval) =>
          interval.start_time !== intervalToRemove.start_time ||
          interval.end_time !== intervalToRemove.end_time
      ),
    }));
  };

  const handleContinue = () => {
    if (selectedList.length === 0) {
      setMessage('Select at least one day.');
      return;
    }

    const missing = selectedList.filter(
      (day) => !availability[day]?.length
    );

    if (missing.length > 0) {
      setMessage(`Add a start time for ${missing.join(', ')}.`);
      return;
    }

    // Keep all existing information when continuing to meeting locations
    navigate(skill?.format === 'online' ? '/teach/review-listing' : NEXT_ROUTE, {
      state: {
        skill,
        duration,
        availability: Object.fromEntries(
          selectedList.map((day) => [day, availability[day]])
        ),
        meetingLocations
      },
    });
  };

  return (
    <>
      <NavBar />

      <main className={styles.page}>
        <div className={styles.container}>
          <header className={styles.header}>
            <p className={styles.eyebrow}>Make it work for you</p>
            <h1 className={styles.title}>When can you teach?</h1>
            <p className={styles.subtitle}>
              Choose your days, then add the times you’re available. You can update these later.
            </p>
          </header>

          <div className={styles.layout}>
            <section className={`${styles.card} ${styles.mainCard}`}>
              <h2 className={styles.cardTitle}>Session duration</h2>

              <div className={styles.durationGroup} role="group" aria-label="Session duration">
                {DURATIONS.map((minutes) => {
                  const isActive = duration === minutes;

                  return (
                    <button
                      key={minutes}
                      type="button"
                      aria-pressed={isActive}
                      className={`${styles.pill}${isActive ? ` ${styles.active}` : ''}`}
                      onClick={() => setDuration(minutes)}
                    >
                      {minutes} minutes
                    </button>
                  );
                })}
              </div>

              <div className={styles.pointsRow}>
                <span className={styles.pointsLabel}>Skill points</span>

                <button
                  type="button"
                  className={styles.helpButton}
                  aria-label="How skill points work"
                  aria-expanded={showPointsHelp}
                  aria-controls="points-help"
                  onClick={() => setShowPointsHelp((open) => !open)}
                >
                  ?
                </button>
              </div>

              {showPointsHelp && (
                <p className={styles.helpText} id="points-help">
                  {skill?.isCommunity ? 'This is a free community session. Neither person earns or spends points.' : `Standard sessions earn ${POINTS_PER_HOUR} teaching points per hour. Learners either swap lessons or use points.`}
                </p>
              )}

              <p className={styles.points}>{skill?.isCommunity ? 'Free community session · No points earned' : `${getPoints(duration)} teaching points`}</p>

              <h2 className={`${styles.cardTitle} ${styles.daysTitle}`} id="days-heading">
                Available days
              </h2>

              <div className={styles.dayGroup} role="group" aria-labelledby="days-heading">
                {DAYS.map((day) => {
                  const isActive = selectedDays.includes(day);

                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={isActive}
                      className={`${styles.pill} ${styles.dayPill}${
                        isActive ? ` ${styles.active}` : ''
                      }`}
                      onClick={() => toggleDay(day)}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className={styles.timesButton}
                aria-expanded={isEditingTimes}
                aria-controls="times-panel"
                onClick={toggleTimesEditor}
              >
                Add or edit times
              </button>

              {isEditingTimes && (
                <div className={styles.timesPanel} id="times-panel">
                  <p className={styles.timesLabel}>
                    Availability for {selectedList.join(', ')}
                  </p>

                  <div className={styles.timeFields}>
                    <div className={styles.timeField}>
                      <label className={styles.timesLabel} htmlFor="start-time">
                        Start time
                      </label>

                      <input
                        id="start-time"
                        className={styles.timeInput}
                        type="time"
                        value={newStartTime}
                        onChange={(event) => {
                          setNewStartTime(event.target.value);
                          setMessage('');
                        }}
                      />
                    </div>

                    <div className={styles.timeField}>
                      <label className={styles.timesLabel} htmlFor="end-time">
                        End time
                      </label>

                      <input
                        id="end-time"
                        className={styles.timeInput}
                        type="time"
                        value={newEndTime}
                        onChange={(event) => {
                          setNewEndTime(event.target.value);
                          setMessage('');
                        }}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    className={styles.saveTimeButton}
                    onClick={saveInterval}
                  >
                    Save interval
                  </button>
                </div>
              )}

              <p
                className={`${styles.hint}${message ? ` ${styles.hintError}` : ''}`}
                role={message ? 'alert' : undefined}
              >
                {message || DEFAULT_HINT}
              </p>

              <button
                type="button"
                className={styles.continueButton}
                onClick={handleContinue}
              >
                {skill?.format === 'online' ? 'Continue to listing review' : 'Continue to meeting details'}
              </button>
            </section>

            <aside className={`${styles.card} ${styles.sideCard}`}>
              <h2 className={styles.sideTitle}>Your weekly availability</h2>
              <p className={styles.sideText}>
                Add one or more time intervals for your selected days.
              </p>

              <ul className={styles.weekList}>
                {DAYS.map((day) => {
                  const times = selectedDays.includes(day)
                    ? availability[day] ?? []
                    : [];

                  return (
                    <li className={styles.weekRow} key={day}>
                      <span className={styles.weekDay}>{day}</span>

                      <span className={styles.weekTimes}>
                        {times.length === 0
                          ? '—'
                          : times.map((interval) => (
                              <span
                                className={styles.chip}
                                key={`${interval.start_time}-${interval.end_time}`}
                              >
                                {formatTime(interval.start_time)} – {formatTime(interval.end_time)}

                                <button
                                  type="button"
                                  className={styles.chipRemove}
                                  aria-label={`Remove ${formatTime(interval.start_time)} to ${formatTime(interval.end_time)} on ${day}`}
                                  onClick={() => removeInterval(day, interval)}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </aside>
          </div>
        </div>
      </main>
    </>
  );
}
