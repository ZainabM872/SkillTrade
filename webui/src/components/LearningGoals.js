
import React, { useState } from "react";
import "../styles/learning-goals.css";

export default function LearningGoals() {
  const [goals, setGoals] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState(5);

  function handleCreateGoal(e) {
    e.preventDefault();

    const newGoal = {
      id: crypto.randomUUID(),
      title: title.trim(),
      target: Number(target),
      completed: 0,
    };

    setGoals((prev) => [...prev, newGoal]);
    setTitle("");
    setTarget(5);
    setShowForm(false);
  }

  function updateProgress(id) {
    setGoals((prev) =>
      prev.map((goal) =>
        goal.id === id
          ? {
              ...goal,
              completed: Math.min(goal.completed + 1, goal.target),
            }
          : goal
      )
    );
  }

  function deleteGoal(id) {
    setGoals((prev) => prev.filter((goal) => goal.id !== id));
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
          onClick={() => setShowForm(!showForm)}
        >
          {showForm ? "Cancel" : "+ Add Goal"}
        </button>
      </div>

      {showForm && (
        <form className="goal-form" onSubmit={handleCreateGoal}>
          <label htmlFor="goal-title">What do you want to learn?</label>
          <input
            id="goal-title"
            type="text"
            placeholder="e.g. Learn Spanish"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={100}
            required
          />

          <label htmlFor="goal-target">Target number of sessions</label>
          <input
            id="goal-target"
            type="number"
            min="1"
            max="1000"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            required
          />

          <button type="submit" className="goal-save-button">
            Create Goal
          </button>
        </form>
      )}

      {goals.length === 0 ? (
        <div className="goals-empty">
          <span className="goals-empty-icon">🎯</span>
          <h3>No learning goals yet</h3>
          <p>
            What have you always wanted to learn? Create your first goal
            and start tracking your progress.
          </p>
          {!showForm && (
            <button
              type="button"
              className="goal-empty-button"
              onClick={() => setShowForm(true)}
            >
              Create your first goal
            </button>
          )}
        </div>
      ) : (
        <div className="goals-grid">
          {goals.map((goal) => {
            const percentage = Math.round(
              (goal.completed / goal.target) * 100
            );
            const isComplete = goal.completed >= goal.target;

            return (
              <article className="goal-card" key={goal.id}>
                <div className="goal-card-heading">
                  <h3>{goal.title}</h3>
                  <button
                    type="button"
                    className="goal-delete-button"
                    onClick={() => deleteGoal(goal.id)}
                    aria-label={`Delete ${goal.title} goal`}
                  >
                    ×
                  </button>
                </div>

                <span className={`goal-status ${isComplete ? "complete" : ""}`}>
                  {isComplete ? "Completed" : "In progress"}
                </span>

                <div className="goal-progress-info">
                  <span>
                    {goal.completed} of {goal.target} sessions
                  </span>
                  <strong>{percentage}%</strong>
                </div>

                <div
                  className="goal-progress-track"
                  role="progressbar"
                  aria-label={`${goal.title} progress`}
                  aria-valuenow={goal.completed}
                  aria-valuemin={0}
                  aria-valuemax={goal.target}
                >
                  <div
                    className="goal-progress-fill"
                    style={{ width: `${percentage}%` }}
                  />
                </div>

                {!isComplete && (
                  <button
                    type="button"
                    className="goal-progress-button"
                    onClick={() => updateProgress(goal.id)}
                  >
                    + Update Progress
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
