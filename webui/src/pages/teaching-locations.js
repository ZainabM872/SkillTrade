import React, { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "../styles/teaching-locations.css";
import NavBar from "../components/NavBar";

const STORAGE_KEY = "skilltrade.teachingLocations.v1";
const emptyLocation = () => ({ name: "", note: "" });

function readLocations() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");

    if (Array.isArray(value)) {
      return value
        .filter((item) => item && typeof item.name === "string")
        .slice(0, 30)
        .map((item) => ({
          name: item.name.trim(),
          note: typeof item.note === "string" ? item.note : ""
        }))
        .filter((item) => item.name);
    }
  } catch {
    return [];
  }
  return [];
}

function LocationForm({
  location,
  onChange,
  error,
  inputRef,
  onAdd,
  onCancel
}) {
  const id = useId();

  return (
    <fieldset className="tl-location-card">
      <legend className="tl-sr-only">New teaching location</legend>

      <div className="tl-card-heading">
        <span className="tl-number" aria-hidden="true">+</span>
        <h3>Add a location</h3>
      </div>

      <label htmlFor={`${id}-name`}>Location name</label>

      <input
        ref={inputRef}
        id={`${id}-name`}
        value={location.name}
        maxLength={100}
        onChange={(event) => onChange("name", event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onAdd();
          }
        }}
        autoComplete="off"
        placeholder="e.g. Mac Hall, food court"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
      />

      {error && (
        <p className="tl-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}

      <label htmlFor={`${id}-note`}>
        Meeting instructions <span className="tl-optional">(optional)</span>
      </label>

      <textarea
        id={`${id}-note`}
        value={location.note}
        maxLength={400}
        rows={3}
        onChange={(event) => onChange("note", event.target.value)}
        placeholder="e.g. Meet by the main entrance, beside the west doors"
        aria-describedby={`${id}-hint`}
      />

      <p className="tl-field-hint" id={`${id}-hint`}>
        Add directions that will help learners find this spot.
      </p>

      <div className="tl-card-actions">
        <button className="tl-secondary" type="button" onClick={onCancel}>Cancel</button>
        <button className="tl-primary" type="button" onClick={onAdd}>Add location</button>
      </div>
    </fieldset>
  );
}

export default function TeachingLocations() {
  const navigate = useNavigate();
  const route = useLocation();
  const inTeachingFlow = route.pathname === "/teach/meeting-details";

  // Information passed from previous pages or the Review Listing edit button
  const {
    skill,
    duration,
    availability,
    meetingLocations
  } = route.state ?? {};

  const isOnlineOnly = skill?.format === "online";

  // If locations were passed through navigation, use those.
  // Otherwise, load saved locations from localStorage.
  const initialLocations =
    Array.isArray(meetingLocations) && meetingLocations.length
      ? meetingLocations
      : readLocations();

  const nextId = useRef(initialLocations.length);
  const [locations, setLocations] = useState(() =>
    initialLocations.map((item, id) => ({
      name: item.name ?? "",
      note: item.note ?? item.details ?? "",
      id
    }))
  );
  const [draft, setDraft] = useState(emptyLocation);
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(
    isOnlineOnly
      ? "Online format selected — you can continue straight to review or save optional spots."
      : "Add the places where you’re happy to teach."
  );
  const nameInput = useRef(null);
  const preview = locations;

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Teaching locations · SkillTrade";

    return () => {
      document.title = previousTitle;
    };
  }, []);

  function addLocation() {
    const name = draft.name.trim();
    if (!name) {
      setAddError("Enter a location name so learners know where to meet.");
      nameInput.current?.focus();
      return;
    }

    setLocations((items) => [
      ...items,
      { name, note: draft.note.trim(), id: nextId.current++ }
    ]);
    setDraft(emptyLocation());
    setAddError("");
    setIsAdding(false);
    setMessage("Location added. Add another or continue.");
  }

  function removeLocation(id) {
    setLocations((items) => items.filter((item) => item.id !== id));
    setMessage("Location removed.");
  }

  function continueToReview(event) {
    event.preventDefault();
    if (saving) return;

    if (!locations.length && !isOnlineOnly) {
      setMessage("Add at least one location before continuing.");
      return;
    }

    setSaving(true);
    const clean = locations.map((item) => ({
      name: item.name.trim(),
      note: item.note.trim()
    }));

    try {
      if (clean.length) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
      }
      navigate("/teach/review-listing", {
        state: {
          skill,
          duration,
          availability,
          meetingLocations: clean
        }
      });
    } catch (error) {
      console.error("Could not save locations:", error);
      setMessage("Could not save locations. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function openLocationForm() {
    setDraft(emptyLocation());
    setAddError("");
    setIsAdding(true);
    requestAnimationFrame(() => nameInput.current?.focus());
  }

  const canContinue = !isAdding && !saving && (locations.length > 0 || isOnlineOnly);

  return (
    <div className="teaching-locations-page">
      <NavBar />

      <main className="tl-main">
        <div className="tl-top-bar">
          <Link
            className="flow-back"
            to={inTeachingFlow ? "/teach/availability" : "/profile"}
            state={route.state}
            aria-label={inTeachingFlow ? "Back to availability" : "Back to profile"}
          >
            ← {inTeachingFlow ? "Back to availability" : "Back to profile"}
          </Link>
          <Link className="flow-back" to="/help">
            Help
          </Link>
        </div>

        <div className="tl-heading">
          <p className="tl-eyebrow">MAKE IT EASY TO MEET</p>
          <h1>Teaching locations</h1>
          <p>
            Choose where you’re happy to teach. Learners pick a location when booking.
          </p>
        </div>

        <div className="tl-layout">
          <form noValidate onSubmit={continueToReview} aria-label="Teaching locations">
            <div className="tl-section-heading">
              <h2>Meeting locations</h2>
              <span>
                {locations.length} location{locations.length !== 1 && "s"}
              </span>
            </div>

            <fieldset className="tl-fields" disabled={saving}>
              <legend className="tl-sr-only">Your meeting locations</legend>

              {locations.map((location, index) => (
                <article className="tl-location-card tl-saved-location" key={location.id}>
                  <div className="tl-card-heading">
                    <span className="tl-number" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <h3>{location.name}</h3>
                    <button
                      className="tl-remove"
                      type="button"
                      onClick={() => removeLocation(location.id)}
                      aria-label={`Remove location ${index + 1}`}
                    >
                      Remove
                    </button>
                  </div>
                  <p>{location.note || "No meeting instructions added."}</p>
                </article>
              ))}

              {isAdding ? (
                <LocationForm
                  location={draft}
                  onChange={(field, value) => {
                    setDraft((current) => ({ ...current, [field]: value }));
                    if (field === "name" && value.trim()) setAddError("");
                  }}
                  error={addError}
                  inputRef={nameInput}
                  onAdd={addLocation}
                  onCancel={() => {
                    setIsAdding(false);
                    setAddError("");
                  }}
                />
              ) : (
                <button
                  className="tl-add"
                  type="button"
                  onClick={openLocationForm}
                  disabled={locations.length >= 30}
                >
                  <span className="tl-add-mark" aria-hidden="true">+</span>
                  Add a location
                </button>
              )}
            </fieldset>
            <aside className="tl-note">
              <h2>A clear meeting point helps</h2>
              <p>Choose a public place and include a floor, entrance, or landmark so learners can find you.</p>
            </aside>
            <button
              className="tl-primary tl-continue"
              type="submit"
              disabled={!canContinue}
              aria-busy={saving}
            >
              {saving ? "Saving…" : "Continue"}
            </button>
            <p className="tl-status" role="status">{message}</p>
          </form>

          <aside className="tl-preview" aria-labelledby="tl-preview-title">
            <div className="tl-preview-heading">
              <p className="tl-eyebrow">LEARNER VIEW</p>
              <span>Live preview</span>
            </div>

            <h2 id="tl-preview-title">Where will we meet?</h2>

            <p className="tl-preview-intro">
              Here’s how your meeting locations will appear when a learner books.
            </p>

            {!preview.length && (
              <p className="tl-empty">
                Add a location to preview the learner’s options.
              </p>
            )}

            {preview.map((item) => (
              <article className="tl-preview-choice" key={item.id}>
                <span className="tl-preview-radio" aria-hidden="true" />

                <div>
                  <h3>{item.name.trim()}</h3>
                  <p>
                    {item.note.trim() || "Meeting instructions will appear here."}
                  </p>
                </div>
              </article>
            ))}

            <p className="tl-preview-footnote">
              The learner chooses one of these locations for their session.
            </p>

            <div className="tl-flow-note">
              <h3>What happens next</h3>
              <ol>
                <li>You add the places where you’re happy to teach.</li>
                <li>A learner picks a spot when booking.</li>
                <li>You both see the meeting instructions.</li>
              </ol>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}