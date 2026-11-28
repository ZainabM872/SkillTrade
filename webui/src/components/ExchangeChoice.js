import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { sessionApi } from "../services/sessions";
import "../styles/exchange-choice.css";

export default function ExchangeChoice({
  listingId,
  options,
  kind,
  onKindChange,
  onReturnChange,
}) {
  const [offerId, setOfferId] = useState("");
  const [date, setDate] = useState(new Date().toLocaleDateString("en-CA"));
  const [details, setDetails] = useState(null);
  const [startTime, setStartTime] = useState("");
  const [mode, setMode] = useState("");
  const [locationId, setLocationId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const offers = (options?.swapOffers || []).filter(
    (item) => !item.is_community && item.duration_minutes === options?.listing.duration_minutes,
  );
  useEffect(() => {
    let cancelled = false;
    setDetails(null);
    setStartTime("");
    setLocationId("");
    setError("");
    if (kind !== "swap" || !offerId) return;
    setLoading(true);
    sessionApi(
      `/api/listings/${offerId}/booking-options?date=${date}&swapWith=${listingId}`,
    )
      .then((data) => {
        if (!cancelled) {
          setDetails(data);
          setMode(
            data.listing.session_mode === "online" ? "online" : "in_person",
          );
        }
      })
      .catch((problem) => {
        if (!cancelled) setError(problem.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [offerId, date, listingId, kind]);
  useEffect(() => {
    onReturnChange(
      kind === "swap" &&
        details &&
        startTime &&
        (mode === "online" || locationId)
        ? {
            listingId: offerId,
            startTime,
            mode,
            locationId: mode === "in_person" ? locationId : null,
          }
        : null,
    );
  }, [kind, details, startTime, mode, locationId, offerId, onReturnChange]);
  return (
    <section
      className="exchange-choice"
      aria-label="How you will exchange skills"
    >
      <h2>How would you like to learn?</h2>
      <label className="exchange-option">
        <input
          type="radio"
          name="booking-kind"
          value="swap"
          checked={kind === "swap"}
          onChange={() => onKindChange("swap")}
        />
        <span>
          <b>Skill swap</b>
          <small>
            Teach an equal-length lesson in return. No points spent.
          </small>
        </span>
      </label>
      <label className="exchange-option">
        <input
          type="radio"
          name="booking-kind"
          value="points"
          checked={kind === "points"}
          onChange={() => onKindChange("points")}
        />
        <span>
          <b>Use points · {options?.learningCost ?? "…"} points</b>
          <small>
            Learn without a return lesson. {options?.availablePoints ?? "…"}{" "}
            points available.
          </small>
        </span>
      </label>
      {kind === "points" &&
        Number(options?.availablePoints) < Number(options?.learningCost) && (
          <p role="status">
            You need more points for a learning-only booking. You can propose a
            skill swap instead.
          </p>
        )}
      <p>
        Teaching earns 15 points per hour. Learning-only sessions cost 60 points
        per hour.
      </p>
      {kind === "swap" && (
        <div className="exchange-return">
          <h3>Your return lesson</h3>
          {!offers.length ? (
            <p>
              You need a published skill of the same duration to propose a swap.{" "}
              <Link to="/teach">Teach a skill</Link>
            </p>
          ) : (
            <>
              <label>
                Skill you will teach
                <select
                  value={offerId}
                  onChange={(e) => setOfferId(e.target.value)}
                >
                  <option value="">Choose your skill</option>
                  {offers.map((item) => (
                    <option key={item.listing_id} value={item.listing_id}>
                      {item.title} · {item.duration_minutes} minutes
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Return lesson date
                <input
                  type="date"
                  value={date}
                  min={new Date().toLocaleDateString("en-CA")}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              {loading && <p role="status">Loading your availability…</p>}
              {error && <p role="alert">{error}</p>}
              {details && (
                <>
                  <label>
                    Return lesson time ({details.timezone})
                    <select
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                    >
                      <option value="">Choose an available time</option>
                      {details.slots.map((slot) => (
                        <option key={slot.start_time} value={slot.start_time}>
                          {new Date(slot.start_time).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                            timeZone: details.timezone,
                          })}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!details.slots.length && (
                    <p>
                      No available times. Choose another date or update your
                      teaching availability.
                    </p>
                  )}
                  {details.listing.session_mode === "both" && (
                    <label>
                      Return lesson format
                      <select
                        value={mode}
                        onChange={(e) => {
                          setMode(e.target.value);
                          setLocationId("");
                        }}
                      >
                        <option value="online">Online</option>
                        <option value="in_person">In person</option>
                      </select>
                    </label>
                  )}
                  {mode === "in_person" && (
                    <label>
                      Return meeting place
                      <select
                        value={locationId}
                        onChange={(e) => setLocationId(e.target.value)}
                      >
                        <option value="">Choose your approved location</option>
                        {details.locations.map((place) => (
                          <option
                            key={place.location_id}
                            value={place.location_id}
                          >
                            {place.location_name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <p>
                    Both lessons are proposed together. Your partner reviews and
                    accepts the whole swap.
                  </p>
                </>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
