import React, { useEffect, useRef, useState } from 'react';
import '../styles/received-reviews.css';

export default function ReceivedReviews({ onClose }) {
  const dialog = useRef(null);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true); setError('');
    async function load() {
      try {
        const response = await fetch('/api/reviews/received', { credentials: 'same-origin', signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load your reviews.');
        if (active) setReviews(data.reviews);
      } catch (problem) {
        if (active) setError(problem.message || 'Could not load your reviews.');
      } finally { if (active) setLoading(false); }
    }
    load();
    return () => { active = false; controller.abort(); };
  }, [retry]);

  return <dialog ref={dialog} className="received-reviews" aria-labelledby="received-reviews-title" onClose={onClose}>
    <header className="received-reviews-header">
      <div><h2 id="received-reviews-title">Reviews received</h2><p>Recent feedback from your completed sessions.</p></div>
      <button type="button" onClick={() => dialog.current.close()}>Close</button>
    </header>
    {loading ? <p role="status">Loading reviews…</p> : error ? <div><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Try again</button></div> : reviews.length ? <ul className="received-reviews-list">
      {reviews.map(review => <li key={review.review_id}>
        <div className="received-review-top"><strong>{review.reviewer_name}</strong><span aria-label={`${review.rating} out of 5 stars`}><span aria-hidden="true">★</span> {review.rating}/5</span></div>
        <p className="received-review-session">{review.skill} · <time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}</time></p>
        {review.comment ? <blockquote>{review.comment}</blockquote> : <p className="received-review-empty-comment">No written comment.</p>}
      </li>)}
    </ul> : <p>No reviews yet. Feedback from completed sessions will appear here.</p>}
  </dialog>;
}
