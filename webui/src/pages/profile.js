import ReliabilityBadge from '../components/ReliabilityBadge';
import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "../styles/profile.css";
import { useAccountSummary } from "../hooks/AccountSummary";
import NavBar from "../components/NavBar";
import { getUserInitials, useCurrentUser } from "../user/CurrentUser";

export default function Main() {
  const { account, error } = useAccountSummary();
  const currentUser = useCurrentUser();
  const displayName = currentUser?.name || account?.name;
  const rating = !account ? "Rating unavailable" : account.review_count ? `${Number(account.average_rating).toFixed(1)} rating (${account.review_count} reviews)` : "No ratings yet";
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
        headers: {
          "X-SkillTrade-Request": "1",
        },
      });
    } finally {
      setLoggingOut(false);
      navigate("/login", { replace: true });
    }
  }

  return (
    <div className="profile-page">
      {/* Global page header */}
      <NavBar />

      {/* Main page content */}
      <main className="profile-content">
        {error && <p role="alert">{error}</p>}
        <section className="welcome-section">
          <p className="section-label">YOUR SKILLTRADE</p>
          <h1 className="greeting">Hello, {displayName || "there"}</h1>
          <p className="location-summary">
            Calgary · Your skills, people, and progress in one place.
          </p>
        </section>

        <div className="profile-layout">
          {/* Profile sidebar */}
          <aside className="profile-card">
            <div className="profile-identity">
              <div className="profile-initials" aria-hidden="true">
                {displayName ? getUserInitials(displayName) : ""}
              </div>
              <h2 className="profile-name">{displayName || "Your account"}</h2>
              <p className="profile-rating">
                <span aria-hidden="true">★</span> {rating}
              </p>
              <p className="profile-rating"><ReliabilityBadge value={account?.reliability} total={account ? Number(account.attended)+Number(account.no_shows) : undefined}/></p>
            </div>

            <div className="points-summary">
              <p className="skill-points">{account ? Number(account.point_balance) : "—"}</p>
              <p className="points-label">skill points</p>
            </div>

            <div className="profile-actions-list">
              <Link to="/skill-points" className="secondary-button">
                Balance &amp; history
              </Link>
              <Link to="/skill-points-faq" className="secondary-button">
                How points work
              </Link>
              <Link to="/teaching-locations" className="secondary-button">
                Teaching locations
              </Link>
              <Link to="/settings" className="secondary-button">
                Settings
              </Link>
              <Link to="/help" className="secondary-button">
                Help & FAQ
              </Link>
              <button
                type="button"
                className="logout-button"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? "Logging out..." : "Log out"}
              </button>
            </div>
          </aside>

          {/* Main profile dashboard */}
          <div className="profile-dashboard">
            <section className="skills-section">
              <div className="section-heading-row">
                <h2 className="content-heading">Skills I teach</h2>
                <Link to="/teach" className="primary-button">
                  + Teach a new skill
                </Link>
              </div>

              <article className="skill-listing">
                <div className="skill-illustration">
                  <div className="skill-artwork" aria-hidden="true">
                    <div className="ellipse" />
                    <div className="ellipse-1" />
                    <div className="skate-icon" />
                  </div>
                  <span className="category-label">
                    SPORTS &amp; MOVEMENT
                  </span>
                </div>

                <div className="skill-details">
                  <h3 className="skill-title">Skating basics</h3>
                  <p className="skill-level">
                    Intermediate <span>·</span> In person
                  </p>
                  <p className="skill-tags">
                    Balance · Confidence · Fundamentals
                  </p>
                  <p className="points-rate">15 points / hour</p>
                </div>
              </article>
            </section>

            <section className="learning-section">
              <h2 className="content-heading">Skills I want to learn</h2>
              <div className="learning-card">
                <div className="learning-tags">
                  <span className="learning-tag">🎸 Guitar</span>
                  <span className="learning-tag">🇰🇷 Korean</span>
                </div>
                <p className="learning-description">
                  Stay curious. Your next skill is waiting.
                </p>
                <div className="learning-links">
                  <Link to="/meeting-location" className="text-link">
                    Preview a guitar meeting location →
                  </Link>
                  <Link to="/explore" className="text-link">
                    Explore skills →
                  </Link>
                </div>
              </div>
            </section>

            <section className="activity-section">
              <h2 className="content-heading">Your activity</h2>
              <div className="activity-grid">
                <article className="activity-card">
                  <p className="activity-number">{account?.sessions_taught ?? "—"}</p>
                  <p className="activity-label">Sessions taught</p>
                </article>

                <article className="activity-card">
                  <p className="activity-number">{account?.sessions_learned ?? "—"}</p>
                  <p className="activity-label">Sessions learned</p>
                </article>

                <article className="activity-card">
                  <p className="activity-number">{account?.review_count ? Number(account.average_rating).toFixed(1) : "—"}</p>
                  <p className="activity-label">Average rating</p>
                </article>
              </div>

              <Link to="/sessions" className="text-link activity-link">
                View your sessions →
              </Link>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
