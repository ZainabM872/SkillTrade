import React, { useEffect, useState } from "react";
import "../styles/learning-goals.css";



async function goalRequest(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.method && options.method !== "GET"
        ? { "X-SkillTrade-Request": "1" }
        : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Could not load or update learning goals. Please try again.");
  }
  return data;
}

export default function LearningGoals() {
  const [goals, setGoals] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState(null);
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyGoalId, setBusyGoalId] = useState(null);
  const [error, setError] = useState("");
  const [listings, setListings] = useState([]);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [targetSessions, setTargetSessions] = useState("5");
  const [selectedListingIds, setSelectedListingIds] = useState([]);
  const [listingSearch, setListingSearch] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    goalRequest("/api/goals", { signal: controller.signal })
      .then(({ goals: savedGoals }) => {
        setGoals(savedGoals);
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    goalRequest("/api/goals/listings", { signal: controller.signal })
      .then((activeListings) => {
        if (!Array.isArray(activeListings)) {
          throw new Error("Could not load active listings.");
        }
        setListings(activeListings);
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setListingsLoading(false);
      });

    return () => controller.abort();
  }, []);

  function closeGoalForm() {
    setShowForm(false);
    setEditingGoalId(null);
    setTitle("");
    setTargetSessions("5");
    setSelectedListingIds([]);
    setListingSearch("");
  }

  function openCreateForm() {
    closeGoalForm();
    setShowForm(true);
    setError("");
  }

  function openEditForm(goal) {
    setShowForm(false);
    setEditingGoalId(String(goal.goal_id));
    setTitle(goal.title);
    setTargetSessions(String(goal.target_sessions));
    setSelectedListingIds(goal.listings
      .map((listing) => String(listing.listing_id))
      .filter((listingId) => listings.some(
        (listing) => String(listing.listing_id) === listingId
      )));
    setListingSearch("");
    setError("");
  }

  async function saveGoal(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    const goalId = editingGoalId;
    try {
      const { goal } = await goalRequest(
        goalId ? `/api/goals/${goalId}` : "/api/goals",
        {
          method: goalId ? "PATCH" : "POST",
          body: JSON.stringify({
            title,
            targetSessions: Number(targetSessions),
            listingIds: selectedListingIds,
          }),
        }
      );
      setGoals((previous) => goalId
        ? previous.map((savedGoal) => String(savedGoal.goal_id) === String(goal.goal_id)
          ? goal
          : savedGoal)
        : [goal, ...previous]);
      closeGoalForm();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteGoal(goalId) {
    setBusyGoalId(goalId);
    setError("");
    try {
      await goalRequest(`/api/goals/${goalId}`, { method: "DELETE" });
      setGoals((prev) => prev.filter((goal) => goal.goal_id !== goalId));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyGoalId(null);
    }
  }

  const searchTerm = listingSearch.trim().toLowerCase();
  const formOpen = showForm || editingGoalId !== null;
  const matchingListings = listings.filter((listing) =>
    `${listing.title} ${listing.teacher_name || ""} ${listing.category || ""}`
      .toLowerCase()
      .includes(searchTerm)
  );

  return (
    <section className="goals-section">
      <div className="goals-heading">
        <div>
          <h2 className="content-heading">My Learning Goals</h2>
          <p className="goals-subtitle">
            Set goals and track your learning progress.
          </p>
        </div>
        <button
          type="button"
          className="goal-add-button"
          onClick={() => formOpen ? closeGoalForm() : openCreateForm()}
        >
          {formOpen ? "Cancel" : "+ Add Goal"}
        </button>
      </div>

      {formOpen && (
        <form className="goal-form" onSubmit={saveGoal}>
          <label htmlFor="goal-title">What do you want to learn?</label>
          <input
            id="goal-title"
            type="text"
            placeholder="e.g. Learn Spanish"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={160}
            required
          />
          <label htmlFor="goal-target-sessions">Sessions to complete</label>
          <input
            id="goal-target-sessions"
            type="number"
            min="1"
            max="2147483647"
            step="1"
            value={targetSessions}
            onChange={(e) => setTargetSessions(e.target.value)}
            required
          />
          <label htmlFor="goal-listing-search">Search active listings</label>
          <input
            id="goal-listing-search"
            type="search"
            placeholder="Search by skill, category, or teacher"
            value={listingSearch}
            onChange={(e) => setListingSearch(e.target.value)}
          />
          <div className="goal-listing-results" aria-live="polite">
            {listingsLoading ? (
              <p>Loading active listings...</p>
            ) : matchingListings.length === 0 ? (
              <p>No active listings match your search.</p>
            ) : (
              <ul>
                {matchingListings.map((listing) => {
                  const listingId = String(listing.listing_id);
                  const alreadyAdded = selectedListingIds.includes(listingId);
                  return (
                    <li key={listingId}>
                      <span>
                        {listing.title}
                        {listing.category ? ` · ${listing.category}` : ""}
                        {listing.teacher_name ? ` · ${listing.teacher_name}` : ""}
                      </span>
                      <button
                        type="button"
                        className="goal-listing-add-button"
                        onClick={() => setSelectedListingIds((previous) =>
                          previous.includes(listingId) ? previous : [...previous, listingId]
                        )}
                        disabled={alreadyAdded}
                      >
                        {alreadyAdded ? "Added" : "Add"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="goal-selected-listings">
            <h3>Selected listings ({selectedListingIds.length})</h3>
            {selectedListingIds.length === 0 ? (
              <p>Search for and add at least one listing.</p>
            ) : (
              <ul>
                {selectedListingIds.map((listingId) => {
                  const listing = listings.find(
                    (item) => String(item.listing_id) === listingId
                  );
                  if (!listing) return null;
                  return (
                    <li key={listingId}>
                      <span>{listing.title}</span>
                      <button
                        type="button"
                        className="goal-listing-remove-button"
                        onClick={() => setSelectedListingIds((previous) =>
                          previous.filter((id) => id !== listingId)
                        )}
                        aria-label={`Remove ${listing.title}`}
                      >
                        Remove
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <button
            type="submit"
            className="goal-save-button"
            disabled={saving || listingsLoading || selectedListingIds.length === 0}
          >
            {saving ? (editingGoalId ? "Saving..." : "Creating...")
              : editingGoalId ? "Save Changes" : "Create Goal"}
          </button>
        </form>
      )}

      {error && <p className="goal-error" role="alert">{error}</p>}

      {loading ? (
        <p>Loading your learning goals...</p>
      ) : goals.length === 0 ? (
        <div className="goals-empty">
          <span className="goals-empty-icon">🎯</span>
          <h3>No learning goals yet</h3>
          <p>
            What have you always wanted to learn? Create your first goal
            and start tracking your progress.
          </p>
        </div>
      ) : (
        <div className="goals-grid">
          {goals.map((goal) => {
            const percentage = goal.progress_percent;
            const isComplete = percentage === 100;
            const isBusy = busyGoalId === goal.goal_id;
            return (
              <article className="goal-card" key={goal.goal_id}>
                <div className="goal-card-heading">
                  <h3>{goal.title}</h3>
                  <div className="goal-card-actions">
                    <button
                      type="button"
                      className="goal-edit-button"
                      onClick={() => openEditForm(goal)}
                      disabled={formOpen || isBusy || listingsLoading}
                      aria-label={`Edit ${goal.title} goal`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="goal-delete-button"
                      onClick={() => deleteGoal(goal.goal_id)}
                      disabled={formOpen || isBusy}
                      aria-label={`Delete ${goal.title} goal`}
                    >
                      ×
                    </button>
                  </div>
                </div>

                <span className={`goal-status ${isComplete ? "complete" : ""}`}>
                  {isComplete ? "Completed" : "In progress"}
                </span>
                <div className="goal-progress-info">
                  <span>Sessions completed</span>
                  <strong>{goal.completed_sessions} / {goal.target_sessions}</strong>
                </div>
                <div className="goal-progress-info">
                  <span>Progress</span>
                  <strong>{percentage}%</strong>
                </div>
                <div
                  className="goal-progress-track"
                  role="progressbar"
                  aria-label={`${goal.title} progress`}
                  aria-valuenow={percentage}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="goal-progress-fill"
                    style={{ width: `${percentage}%` }}
                  />
                </div>
                <p className="goal-listing-summary">
                  Counting sessions from: {goal.listings.map((listing) => listing.title).join(", ")}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
