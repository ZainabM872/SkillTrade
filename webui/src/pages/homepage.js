import { useState, useEffect } from "react";
import "../styles/homepage.css";
import "../App.css";
import { useNavigate } from "react-router-dom";
import Filters from "./filters";
import NavBar from "../components/NavBar";
import { useCurrentUser } from "../user/CurrentUser";
import { useOnlineStatus } from "../hooks/checkOnlineStatus";

function pickRandom(items, count) {
  const remaining = [...items];
  const picked = [];

  while (picked.length < count && remaining.length > 0) {
    const index = Math.floor(Math.random() * remaining.length);
    picked.push(remaining[index]);
    remaining.splice(index, 1);
  }

  return picked;
}

export default function Main() {
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const [featured, setFeatured] = useState([]);
  const [featuredLoading, setFeaturedLoading] = useState(true);
  const [featuredError, setFeaturedError] = useState("");
  const online = useOnlineStatus();

  useEffect(() => {
    if (!online) {
      setFeaturedLoading(false);
      setFeaturedError("You’re offline. We’ll reload when you reconnect.");
      return;
    }

    const controller = new AbortController();

    async function loadFeatured() {
      try {
        setFeaturedError("");
        setFeaturedLoading(true);
        const response = await fetch("/api/listings", {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("Could not load skills.");
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Invalid listings response.");
        setFeatured(pickRandom(data, 3));
        setFeaturedLoading(false);
      } catch (error) {
        if (error.name !== "AbortError") {
          setFeaturedError(
            "Could not load skills. Please refresh and try again.",
          );
          setFeaturedLoading(false);
        }
      }
    }

    loadFeatured();
    return () => controller.abort();
  }, [online]);

  const [showFilters, setShowFilters] = useState(false);
  const [query, setQuery] = useState("");

  // Close the popup and open explore with the chosen filters
  const handleApplyFilters = (filters) => {
    setShowFilters(false);
    navigate("/explore", { state: { filters, query } });
  };

  // pressing Enter in the search box also goes to Explore
  const handleSearchKeyDown = (e) => {
    if (e.key === "Enter") navigate("/explore", { state: { query } });
  };

  return (
    <main>
      {/* top banner with logo, points, and navigation links */}
      <NavBar />

      {/* main content area with welcome message, search bar, and featured skills */}
      <div className="page">
        <span className="text-7">YOUR COMMUNITY. YOUR CURIOSITY.</span>
        <span className="text-8">
          What will you learn next
          {currentUser?.name ? `, ${currentUser.name}` : ""}?
        </span>
        <span className="text-9">
          Find your next skill, share your own, and make room for something new.
        </span>

        <div className="search-row">
          <span className="wrapper">
            <span className="search-icon" />
            <span className="search-input-wrap">
              <input
                type="text"
                placeholder="Search skills, teachers, or interests…"
                aria-label="Search skills, teachers, or interests"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
              />
            </span>
          </span>
          <button
            type="button"
            className="wrapper-2"
            aria-haspopup="dialog"
            onClick={() => setShowFilters(true)}
          >
            <span className="filter-icon" />
            <span className="text-c">Filters</span>
          </button>
        </div>

        {/* promo banner */}
        <div className="box-2">
          <div className="section-3">
            <span className="promo-text">TEACH. EARN. LEARN.</span>
            <span className="promo-text">Turn your skills into new ones.</span>
            <span className="promo-text">
              Earn 15 points for every hour you teach.
            </span>
          </div>

          {/* clickable: how points work */}
          <button
            type="button"
            className="box-3"
            onClick={() => navigate("/skill-points-faq")}
          >
            <span className="promo-text">How points work</span>
          </button>
        </div>

        <div className="section-header">
          <span className="section-title">Featured skills</span>
          <span className="section-link">Explore all →</span>
        </div>

        {/* clickable: each skill card */}
        {featuredLoading ? (
          <p role="status">Loading skills...</p>
        ) : featuredError ? (
          <p role="alert">{featuredError}</p>
        ) : featured.length > 0 ? (
          <div className="section-4">
            {featured.map((s) => (
              <button
                key={s.listing_id}
                type="button"
                className="section-5"
                onClick={() => navigate(`/booking?listing=${s.listing_id}`)}
              >
                <span
                  className="placeholder"
                  aria-hidden="true"
                  style={
                    s.image_url
                      ? { backgroundImage: `url(${s.image_url})` }
                      : undefined
                  }
                />
                <span className="text-13">{s.title}</span>
                <span className="text-14">
                  {s.teacher_name} ·{" "}
                  {s.session_mode === "online"
                    ? "Online"
                    : s.session_mode === "in_person"
                      ? "In person"
                      : "Online or in person"}
                </span>
                <span className="text-15">
                  {s.review_count
                    ? `★ ${Number(s.average_rating).toFixed(1)} (${s.review_count} reviews)`
                    : "No ratings yet"}
                </span>
                <span className="text-16">
                  {s.duration_minutes} minutes ·{" "}
                  {s.is_community
                    ? "Free community session"
                    : `Swap or use ${s.duration_minutes} points`}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p>No skills available yet.</p>
        )}

        {/* clickable: teach a new skill */}
        <button
          type="button"
          className="teach-button"
          onClick={() => navigate("/teach")}
        >
          <span className="promo-text">Teach a new skill</span>
        </button>
      </div>

      {/* Filters popup */}
      {showFilters && (
        <Filters
          onClose={() => setShowFilters(false)}
          onApply={handleApplyFilters}
        />
      )}
    </main>
  );
}
