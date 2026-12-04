import { Link } from "react-router-dom";
import React, { useEffect, useState } from "react";

const formatLabels = {
  online: "Online",
  in_person: "In person",
  both: "Online or in person",
};

const CATEGORY_FALLBACK_IMAGES = {
  music:
    "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=800&q=80",
  art:
    "https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=800&q=80",
  "sports & movement":
    "https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=800&q=80",
  sports:
    "https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=800&q=80",
  "food & drink":
    "https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=800&q=80",
  food:
    "https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=800&q=80",
  languages:
    "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=800&q=80",
  technology:
    "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=800&q=80",
  photography:
    "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=800&q=80",
};

const CATEGORY_ID_FALLBACK_IMAGES = {
  1: CATEGORY_FALLBACK_IMAGES.photography,
  2: CATEGORY_FALLBACK_IMAGES.music,
  3: CATEGORY_FALLBACK_IMAGES.art,
  4: CATEGORY_FALLBACK_IMAGES["sports & movement"],
  5: CATEGORY_FALLBACK_IMAGES["food & drink"],
  6: CATEGORY_FALLBACK_IMAGES.languages,
  7: CATEGORY_FALLBACK_IMAGES.technology,
};

const DEFAULT_SKILL_IMAGE =
  "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=800&q=80";

function getSkillImage(skill) {
  const imageUrl =
    typeof skill?.image_url === "string" ? skill.image_url.trim() : "";
  if (imageUrl) return imageUrl;

  const rawCategory =
    typeof skill?.category === "string"
      ? skill.category
      : skill?.category?.name || skill?.category_name || "";
  const normalizedKey = rawCategory.trim().toLowerCase();

  if (normalizedKey && CATEGORY_FALLBACK_IMAGES[normalizedKey]) {
    return CATEGORY_FALLBACK_IMAGES[normalizedKey];
  }

  const categoryId = skill?.category_id ?? skill?.category?.category_id;
  if (categoryId != null && CATEGORY_ID_FALLBACK_IMAGES[Number(categoryId)]) {
    return CATEGORY_ID_FALLBACK_IMAGES[Number(categoryId)];
  }

  return DEFAULT_SKILL_IMAGE;
}

export default function TeachingSkills() {
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let controller;
    async function load() {
      controller?.abort();
      controller = new AbortController();
      const request = controller;
      setLoading(true);
      setError("");
      setListings([]);
      try {
        const response = await fetch("/api/teaching-listings", {
          credentials: "same-origin",
          signal: request.signal,
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Could not load your teaching skills.");
        if (!Array.isArray(data.listings))
          throw new Error("Could not load your teaching skills.");
        if (!request.signal.aborted) setListings(data.listings);
      } catch (problem) {
        if (!request.signal.aborted)
          setError(problem.message || "Could not load your teaching skills.");
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", load);
    };
  }, [retry]);

  if (loading) return <p role="status">Loading your teaching skills…</p>;
  if (error)
    return (
      <div>
        <p role="alert">{error}</p>
        <button
          className="secondary-button"
          onClick={() => setRetry((value) => value + 1)}
        >
          Try again
        </button>
      </div>
    );
  if (!listings.length)
    return <p className="profile-teaching-empty">Share a skill you’d like to teach.</p>;
  return (
    <div className="profile-teaching-listings">
      <p>
        These are your published skills. Skill swaps offer your standard listings
        that match the other lesson’s duration. Community sessions are booked free.
      </p>
      {listings.map((listing) => (
        <article className="skill-listing" key={listing.listing_id}>
          <div className="skill-illustration" aria-hidden="true">
            <img
              src={getSkillImage(listing)}
              alt=""
              className="skill-illustration-img"
            />
            <span className="category-label">{listing.category}</span>
          </div>
          <div className="skill-details">
            <h3 className="skill-title">{listing.title}</h3>
            <p className="skill-level">
              {listing.difficulty} · {formatLabels[listing.session_mode]} ·{" "}
              {listing.duration_minutes} minutes
            </p>
            <p className="skill-tags">{listing.description}</p>
            <p className="points-rate">
              {listing.is_community
                ? "Free community session · No points earned or spent"
                : `Earn ${Number(listing.point_cost)} points when you teach this session`}
            </p>
          </div>
        </article>
      ))}
    </div>
  );
}