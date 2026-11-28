import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "../styles/skill-points-faq.css";
import NavBar from "../components/NavBar";

// The saved help article's content stays separate from its search and layout.
const questions = [
  {
    question: "What are skill points?",
    paragraphs: [
      "Skill points connect teaching and learning in SkillTrade. Swap equal-length lessons without spending points, or earn points by teaching and spend them on learning-only sessions.",
      "Check the point cost on the listing before sending a session request.",
    ],
  },
  {
    question: "Do new accounts receive any points?",
    paragraphs: [
      "New accounts receive 15 welcome points once at signup, enough for a 30-minute points lesson when one is available. A full hour costs 30 points. Logging in again does not award more points.",
      "Teach to earn more, arrange a skill swap, or choose a free community session. Existing accounts keep their current balances.",
    ],
  },
  {
    question: "Can I learn without points or a skill to swap?",
    paragraphs: [
      "Look for a free community session. The teacher volunteers their time: you need zero points and owe no return lesson.",
      "Neither person earns or spends points. Availability depends on teachers choosing to offer free sessions.",
    ],
    link: {to:"/explore",label:"Find free community sessions",state:{filters:{points:"Free community sessions"}}},
  },
  {
    question: "How do I earn points?",
    paragraphs: [
      "Create a skill listing and teach a session. After meeting, complete the attendance and session-completion steps shown in the app.",
      "Standard teaching earns 15 points per hour, after both people confirm completion. Free community sessions earn no points. A 30-minute lesson earns 7.5 points. Teachers choose duration and availability; the reward rate is fixed.",
    ],
  },
  {
    question: "How many points does a session cost?",
    paragraphs: [
      "Skill swaps cost no points: each person teaches an equal-length lesson. Learning-only bookings cost 30 points per hour: 30 minutes costs 15 points, and 90 minutes costs 45.",
      "Two hours of completed teaching earns 30 points—enough for one hour of learning without a return lesson. Existing bookings keep their original payment terms.",
    ],
  },
  {
    question: "Where can I see my balance?",
    paragraphs: [
      "Open Your skill points to see your saved balance and point history.",
      "The session cost and your available balance are different: one is what a session requires, and the other is what you have available.",
    ],
    link: { to: "/skill-points", label: "View your points" },
  },
  {
    question: "What happens after a session?",
    paragraphs: [
      "After the scheduled end, both participants confirm the session. Once both confirmations are saved, the teacher earns the fixed teaching reward. For learning-only sessions, the learner spends the reserved cost; the teacher receives 15 points per hour, not the entire redemption amount. The remaining points leave circulation. You can then leave a rating.",
      "Your star rating describes the teaching experience. Reliability reflects attendance and no-shows separately.",
    ],
    link: { to: "/rate-session", label: "Rate a completed session" },
  },
  {
    question: "What if a session is cancelled or someone misses it?",
    paragraphs: [
      "Use the session’s cancellation or attendance flow to record what happened. Review any point-related conditions shown before confirming.",
      "If the point outcome is unclear, contact support through Help and include the session details. Cancelled learning-only bookings release their reserved points. Unresolved attendance reports pause completion and spending. Missed sessions do not earn a teaching reward.",
    ],
  },
];

export default function SkillPointsFaq() {
  const [search, setSearch] = useState("");
  const searchInput = useRef(null);
  const query = search.trim().toLowerCase();
  const matchingQuestions = questions.filter((item) => {
    const text = [item.question, ...item.paragraphs, item.link?.label || ""].join(" ").toLowerCase();
    return text.includes(query);
  });

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Skill points FAQ · SkillTrade";
    return () => { document.title = previousTitle; };
  }, []);

  function clearSearch() {
    setSearch("");
    searchInput.current.focus();
  }

  return (
    <div className="skill-points-faq-page">
      <NavBar />
      <main className="sp-main">
        <Link className="flow-back" to="/help">Help</Link>
        <Link className="flow-back" to="/help">← Back to Help centre</Link>
        <div className="sp-heading"><p className="eyebrow">SHARE WHAT YOU KNOW. LEARN SOMETHING NEW.</p><h1>How do skill points work?</h1><p>Understand how teaching, booking, and session completion fit together.</p></div>
        <div className="faq-workspace">
          <section className="faq-main" aria-labelledby="questions-title">
            <label htmlFor="points-faq-search" className="search-label">Find an answer</label>
            <div className="faq-search">
              <input ref={searchInput} id="points-faq-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search points, booking, balance…" autoComplete="off" aria-controls="points-faq-list" />
              {search.length > 0 && <button type="button" className="clear-search" onClick={clearSearch}>Clear</button>}
            </div>
            <div className="faq-toolbar"><h2 id="questions-title">Common questions</h2><span role="status">{query ? `${matchingQuestions.length} matching answer${matchingQuestions.length === 1 ? "" : "s"}` : `${questions.length} answers`}</span></div>
            <div id="points-faq-list">
              {matchingQuestions.map((item) => (
                // A new search opens matches; clearing returns to the first answer open.
                <details key={`${item.question}-${query}`} open={Boolean(query) || item === questions[0]}>
                  <summary>{item.question}</summary>
                  <div className="answer">{item.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}{item.link && <Link to={item.link.to} state={item.link.state}>{item.link.label}</Link>}</div>
                </details>
              ))}
            </div>
            {matchingQuestions.length === 0 && <div className="empty-results"><h3>No matching answers</h3><p>Try “balance”, “duration”, or “attendance”.</p><button className="secondary" type="button" onClick={clearSearch}>Show all answers</button></div>}
            <section className="help-footer"><h2>Still unsure?</h2><p>For a specific booking or point balance, use Contact support in the app’s Help centre.</p><Link className="secondary support-link" to="/contact-support">Contact support</Link><Link className="secondary support-link related-link" to="/reliability-faq">How reliability works</Link></section>
          </section>
          <aside className="points-sidebar" aria-label="Understanding skill points">
            <section className="points-card"><span className="eyebrow">THE POINTS CYCLE</span><h2>A skill shared.<br />A new possibility.</h2><ol className="cycle">
              <li><span aria-hidden="true">01</span><div><b>Teach what you know</b><p>Share a skill through a session.</p></div></li>
              <li><span aria-hidden="true">02</span><div><b>Earn skill points</b><p>Complete the session flow.</p></div></li>
              <li><span aria-hidden="true">03</span><div><b>Learn something new</b><p>Use points toward another skill.</p></div></li>
            </ol></section>
            <section className="example-card"><span className="eyebrow">READING A SESSION COST</span><h2>Acoustic Guitar</h2><p>Learning-only booking · Not your balance</p><div className="example-cost"><strong>30 <span>points</span></strong><span>60-minute session</span></div><p className="example-note">The teacher earns 15 points. Or propose an equal-length skill swap and spend no points.</p></section>
            <section className="quick-guide"><h2>Before you book</h2><ul><li>Check the point cost.</li><li>Review the duration and format.</li><li>Choose a location you can attend.</li></ul><Link className="secondary quick-link" to="/meeting-location">Preview choosing a location</Link></section>
          </aside>
        </div>
      </main>
    </div>
  );
}
