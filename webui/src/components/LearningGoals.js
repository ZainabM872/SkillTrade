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
  const [title, setTitle] = useState("");
  const [progressDrafts, setProgressDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyGoalId, setBusyGoalId] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    goalRequest("/api/goals", { signal: controller.signal })
      .then(({ goals: savedGoals }) => {
        setGoals(savedGoals);
        setProgressDrafts(Object.fromEntries(
          savedGoals.map((goal) => [goal.goal_id, String(goal.progress_percent)])
        ));
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function createGoal(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const { goal } = await goalRequest("/api/goals", {
        method: "POST",
        body: JSON.stringify({ title }),
      });
      setGoals((prev) => [goal, ...prev]);
      setProgressDrafts((prev) => ({ ...prev, [goal.goal_id]: "0" }));
      setTitle("");
      setShowForm(false);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function updateProgress(e, goal) {
    e.preventDefault();
    setBusyGoalId(goal.goal_id);
    setError("");
    try {
      const { goal: updatedGoal } = await goalRequest(
        `/api/goals/${goal.goal_id}/progress`,
        {
          method: "POST",
          body: JSON.stringify({
            progressPercent: Number(progressDrafts[goal.goal_id]),
          }),
        }
      );
      setGoals((prev) => prev.map((item) =>
        item.goal_id === goal.goal_id ? updatedGoal : item
      ));
      setProgressDrafts((prev) => ({
        ...prev,
        [goal.goal_id]: String(updatedGoal.progress_percent),
      }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyGoalId(null);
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
          onClick={() => setShowForm((visible) => !visible)}
        >
          {showForm ? "Cancel" : "+ Add Goal"}
        </button>
      </div>

      {showForm && (
        <form className="goal-form" onSubmit={createGoal}>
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
          <button type="submit" className="goal-save-button" disabled={saving}>
            {saving ? "Creating..." : "Create Goal"}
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
                  <button
                    type="button"
                    className="goal-delete-button"
                    onClick={() => deleteGoal(goal.goal_id)}
                    disabled={isBusy}
                    aria-label={`Delete ${goal.title} goal`}
                  >
                    ×
                  </button>
                </div>

                <span className={`goal-status ${isComplete ? "complete" : ""}`}>
                  {isComplete ? "Completed" : "In progress"}
                </span>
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

                <form
                  className="goal-progress-form"
                  onSubmit={(e) => updateProgress(e, goal)}
                >
                  <label htmlFor={`goal-progress-${goal.goal_id}`}>
                    Update progress (%)
                  </label>
                  <input
                    id={`goal-progress-${goal.goal_id}`}
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    required
                    value={progressDrafts[goal.goal_id] ?? percentage}
                    onChange={(e) => setProgressDrafts((prev) => ({
                      ...prev,
                      [goal.goal_id]: e.target.value,
                    }))}
                  />
                  <button
                    type="submit"
                    className="goal-progress-button"
                    disabled={isBusy}
                  >
                    {isBusy ? "Saving..." : "Save Progress"}
                  </button>
                </form>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
