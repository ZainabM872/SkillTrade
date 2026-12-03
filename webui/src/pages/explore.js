import ReliabilityBadge from "../components/ReliabilityBadge";
import { useEffect, useState } from "react";
import NavBar from "../components/NavBar";
import "../styles/explore.css";
import { Link, useNavigate, useLocation } from "react-router-dom";
import Filters from "./filters";
import { useOnlineStatus } from "../hooks/checkOnlineStatus";

const CATEGORY_FALLBACK_IMAGES = {
  music:
    "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=900&q=80",
  "sports & movement":
    "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=900&q=80",
  sports:
    "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=900&q=80",
  "food & drink":
    "https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=900&q=80",
  food:
    "https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=900&q=80",
  art:
    "https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=900&q=80",
  photography:
    "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=900&q=80",
  languages:
    "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=900&q=80",
  technology:
    "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80",
};

const DEFAULT_FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=900&q=80";

function getCategoryImage(category) {
  if (!category) return DEFAULT_FALLBACK_IMAGE;
  return (
    CATEGORY_FALLBACK_IMAGES[category.trim().toLowerCase()] ||
    DEFAULT_FALLBACK_IMAGE
  );
}

export default function Explore() {
  const navigate = useNavigate();
  const [skills, setSkills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // "Show matching skills": close the popup and open Explore with the chosen filters
  const location = useLocation();
  const [filters, setFilters] = useState(location.state?.filters ?? {});

  const online = useOnlineStatus();

  const handleApplyFilters = (values) => {
    setFilters(values);
    setShowFilters(false);
  };

  useEffect(() => {
    if (!online) {
      setLoading(false);
      setError("You’re offline. We’ll reload when you reconnect.");
      return;
    }
    const controller = new AbortController();

    async function loadSkills() {
      try {
        setError("");
        setLoading(true);
        const response = await fetch("/api/listings", {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("Could not load skills.");
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Invalid listings response.");
        setSkills(data);
        setLoading(false);
      } catch (error) {
        if (error.name !== "AbortError") {
          setError("Could not load skills. Please refresh and try again.");
          setLoading(false);
        }
      }
    }

    loadSkills();
    return () => controller.abort();
  }, [online]);

  const categories = [
    "All",
    ...new Set(skills.map((s) => s.category).filter(Boolean)),
  ];

  const [query, setQuery] = useState(location.state?.query ?? "");
  const [category, setCategory] = useState("All");
  const [showFilters, setShowFilters] = useState(false);
  const q = query.trim().toLowerCase();

  const isSet = (value, anyLabel) => value && value !== anyLabel;

  const visible = skills.filter((s) => {
    if (category !== "All" && s.category !== category) return false;

    if (
      q &&
      !`${s.title} ${s.teacher_name} ${s.category || ""}`
        .toLowerCase()
        .includes(q)
    )
      return false;

    if (filters.points === "Free community sessions" && !s.is_community)
      return false;
    const type = filters.sessionType;
    if (type === "In person" && s.session_mode === "online") return false;
    if (type === "Online" && s.session_mode === "in_person") return false;
    if (type === "Both" && s.session_mode !== "both") return false;

    if (
      isSet(filters.difficulty, "Any level") &&
      s.difficulty?.toLowerCase() !== filters.difficulty.toLowerCase()
    )
      return false;

    if (
      isSet(filters.points, "Any cost") &&
      (s.is_community ? 0 : Number(s.duration_minutes) / 2) >
        parseFloat(filters.points)
    )
      return false;

    if (
      isSet(filters.duration, "Any duration") &&
      Number(s.duration_minutes) !== parseFloat(filters.duration)
    )
      return false;

    return true;
  });

  return (
    <main>
      <NavBar />

      <div className="explore-page">
        <p className="explore-eyebrow">FIND YOUR NEXT “I CAN”</p>
        <h1 className="explore-title">Explore skills</h1>
        <p className="explore-sub">
          A little curiosity goes a long way. Find people who can help you grow.
        </p>

        <form
          className="explore-search-row"
          role="search"
          onSubmit={(e) => e.preventDefault()}
        >
          <label className="explore-search">
            <span className="explore-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="explore-search-input"
              placeholder="Search skills or teachers…"
              aria-label="Search skills or teachers"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          <button
            type="button"
            className="wrapper-2"
            aria-haspopup="dialog"
            onClick={() => setShowFilters(true)}
          >
            <span className="filter-icon" />
            <span className="text-c">Filters</span>
          </button>
        </form>

        <div className="explore-pills" role="group" aria-label="Categories">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              className={`explore-pill${category === c ? " is-selected" : ""}`}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="explore-results-header">
          <h2 className="explore-results-title">Skills for you</h2>
          <span className="explore-results-count">
            {visible.length} {visible.length === 1 ? "skill" : "skills"}
          </span>
        </div>

        {loading ? (
          <p className="explore-empty" role="status">
            Loading skills...
          </p>
        ) : error ? (
          <p className="explore-empty" role="alert">
            {error}
          </p>
        ) : visible.length > 0 ? (
          <div className="explore-grid">
            {visible.map((s) => {
              const fallbackSrc = getCategoryImage(s.category);
              const thumbSrc = s.image_url?.trim() || fallbackSrc;

              return (
                <article className="explore-card-group" key={s.listing_id}>
                  <button
                    type="button"
                    className="explore-card"
                    aria-label={`Book ${s.title}`}
                    onClick={() => navigate(`/booking?listing=${s.listing_id}`)}
                  >
                    <span className="explore-card-thumb">
                      <img
                        src={thumbSrc}
                        alt=""
                        className="explore-card-thumb-img"
                        loading="lazy"
                        onError={(e) => {
                          if (e.currentTarget.src !== fallbackSrc) {
                            e.currentTarget.src = fallbackSrc;
                          }
                        }}
                      />
                      {s.category && (
                        <span className="explore-card-thumb-badge">
                          {s.category}
                        </span>
                      )}
                    </span>
                    <span className="explore-card-title">{s.title}</span>
                    <span className="explore-card-meta">
                      {s.teacher_name} ·{" "}
                      {s.session_mode === "online"
                        ? "Online"
                        : s.session_mode === "in_person"
                          ? "In person"
                          : "Online or in person"}
                    </span>
                    <span className="explore-card-rating">{s.description}</span>
                    <span className="explore-card-rating">
                      {s.review_count
                        ? `★ ${Number(s.average_rating).toFixed(1)} (${s.review_count} reviews)`
                        : "No ratings yet"}
                    </span>
                    <span className="explore-card-rating">
                      <ReliabilityBadge
                        value={s.reliability}
                        total={s.reliability_sessions}
                      />
                    </span>
                    <span className="explore-card-price">
                      {s.duration_minutes} minutes ·{" "}
                      {s.is_community
                        ? "Free community session"
                        : `Swap or use ${s.duration_minutes} points`}
                    </span>
                  </button>
                  <Link
                    className="explore-report-link"
                    to={`/community?type=listing&id=${s.listing_id}`}
                    aria-label={`Report listing: ${s.title}`}
                  >
                    Report listing
                  </Link>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="explore-empty">
            No skills match your search. Try a different word or clear the
            filters.
          </p>
        )}

        <section className="explore-cta" aria-labelledby="explore-cta-title">
          <div className="explore-cta-text">
            <h2 id="explore-cta-title" className="explore-cta-title">
              Something to share?
            </h2>
            <p className="explore-cta-sub">
              Your everyday skills could be someone else’s next discovery.
            </p>
          </div>
          <button
            type="button"
            className="explore-cta-btn"
            onClick={() => navigate("/teach")}
          >
            Teach a skill
          </button>
        </section>
      </div>

      {showFilters && (
        <Filters
          initial={filters}
          onClose={() => setShowFilters(false)}
          onApply={handleApplyFilters}
        />
      )}
    </main>
  );
}