import { Link } from "react-router-dom";
import React, { useEffect, useState } from "react";

const formatLabels = {
  online: "Online",
  in_person: "In person",
  both: "Online or in person",
};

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
    return (
      <p>
        You haven’t published any active skills yet. Choose “Teach a new skill”
        to add your first one. Or <Link to="/explore" state={{filters:{points:"Free community sessions"}}}>find a free community session</Link> to start learning.
      </p>
    );
  return (
    <div className="profile-teaching-listings">
      <p>
        These are your published skills. Skill swaps offer your standard listings
        that match the other lesson’s duration. Community sessions are booked free.
      </p>
      {listings.map((listing) => (
        <article className="skill-listing" key={listing.listing_id}>
          <div className="skill-illustration" aria-hidden="true">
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
              {listing.is_community ? 'Free community session · No points earned or spent' : `Earn ${Number(listing.point_cost)} points when you teach this session`}
            </p>
          </div>
        </article>
      ))}
    </div>
  );
}
