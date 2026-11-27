import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import NavBar from "../components/NavBar";
import "../styles/community.css";

async function communityApi(path, method = "GET", body) {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-SkillTrade-Request": "1",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "Unable to complete this request.");
  return data;
}
const roleName = (role) =>
  ({
    student: "User",
    moderator: "Moderator",
    admin: "Platform administrator",
  })[role] || role;
const contentType = (report) =>
  report.review_id
    ? "Review"
    : report.listing_id
      ? "Listing"
      : report.session_id
        ? "Session"
        : "Concern";
const closed = (report) => ["resolved", "dismissed"].includes(report.status);
const dateLabel = (value) =>
  value
    ? new Date(value).toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Just now";
function Badge({ value }) {
  return <span className={`community-status is-${value}`}>{value}</span>;
}
function Empty({ title, children }) {
  return (
    <div className="community-empty">
      <span aria-hidden="true">✓</span>
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}
function Confirmation({ title, description, busy, onCancel, onConfirm }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="community-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <p className="community-eyebrow">REVIEW YOUR DECISION</p>
      <h2>{title}</h2>
      <p>{description}</p>
      <div className="community-actions">
        <button
          className="community-secondary"
          onClick={onCancel}
          disabled={busy}
        >
          Go back
        </button>
        <button onClick={onConfirm} disabled={busy}>
          {busy ? "Saving…" : "Confirm change"}
        </button>
      </div>
    </dialog>
  );
}
function ReportDetail({ report, busy, onAction }) {
  const attendanceReport=report.session_id && report.reason.startsWith("Attendance: ");
  const [reason, setReason] = useState("");
  const [decision, setDecision] = useState(null);
  const labels = {
    resolve: "Resolve without hiding",
    dismiss: "Dismiss report",
    hide: "Hide content & resolve",
    no_show: `Confirm ${report.reported_partner || "partner"} did not attend`,
    both_attended: "Confirm both people attended",
  };
  return (
    <section
      className="community-card community-detail"
      aria-label="Report details"
    >
      <div className="community-card-heading">
        <div>
          <p className="community-eyebrow">
            REPORT #{report.report_id} · {dateLabel(report.created_at)}
          </p>
          <h2>{report.subject}</h2>
        </div>
        <Badge value={report.status} />
      </div>
      <div className="community-evidence">
        <span className="community-eyebrow">
          REPORTED {contentType(report).toUpperCase()}
        </span>
        <h3>{report.subject}</h3>
        {report.review_rating && <p>★ {report.review_rating} / 5</p>}
        <p>
          {report.review_id
            ? report.review_comment || "No written comment."
            : report.listing_description || (report.session_id ? "Review the saved session attendance below." : "Content preview is unavailable.")}
        </p>
        <span className="community-muted">
          {report.session_id ? "Session status:" : "Content is"} {report.content_status || "unavailable"}
        </span>
      </div>
      {report.attendance_details && <div className="community-evidence"><h3>Saved attendance</h3><p>Reported by {report.reporter_name || 'a participant'} · Scheduled end: {new Date(report.attendance_details.end_time).toLocaleString()}</p>{report.attendance_details.participants?.map((person,index)=><p key={index}><strong>{person.name}</strong><br/>Arrival: {person.arrived_at ? new Date(person.arrived_at).toLocaleString() : 'Not recorded'}<br/>Meetup: {person.met_at ? new Date(person.met_at).toLocaleString() : 'Not recorded'}</p>)}{report.attendance_details.concerns?.filter(item=>String(item.report_id)!==String(report.report_id)).map(item=><blockquote key={item.report_id}>{item.reporter}: {item.reason}</blockquote>)}</div>}
      <h3>Reported concern</h3>
      <blockquote>{report.reason}</blockquote>
      {!closed(report) ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setDecision(attendanceReport ? 'both_attended' : 'resolve');
          }}
        >
          <label htmlFor="decision-reason">Decision reason</label>
          <p className="community-field-help">
            Explain your decision. It will be saved in the staff activity log.
          </p>
          <textarea
            id="decision-reason"
            placeholder="Summarize what you reviewed and why you are taking action."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={5}
            maxLength={1000}
            required
            disabled={busy}
          />
          <div className="community-actions">
            <button disabled={busy || reason.trim().length < 5}>
              {attendanceReport ? 'Both people attended' : 'Resolve report'}
            </button>
            {attendanceReport && <button type="button" className="community-danger" disabled={busy || reason.trim().length<5} onClick={()=>setDecision('no_show')}>Confirm {report.reported_partner || 'partner'} no-show</button>}
            <button
              type="button"
              className="community-secondary"
              disabled={busy || reason.trim().length < 5}
              onClick={() => setDecision("dismiss")}
            >
              Dismiss report
            </button>
            {(report.listing_id || report.review_id) &&
              report.content_status !== "hidden" && (
                <button
                  type="button"
                  className="community-danger"
                  disabled={busy || reason.trim().length < 5}
                  onClick={() => setDecision("hide")}
                >
                  Hide content & resolve
                </button>
              )}
          </div>
        </form>
      ) : (
        <p className="community-resolved">
          This report is closed. The decision is recorded in staff activity.
        </p>
      )}
      {decision && (
        <Confirmation
          title={labels[decision]}
          description={
            attendanceReport ? (decision==='no_show' ? `The missed session will be closed without payment. ${report.reported_partner || 'The reported participant'} will receive a confirmed no-show outcome in reliability.` : 'The report will close and normal session completion will be available again. No points transfer until the participants finish the completion flow.') : decision === "hide"
              ? `“${report.subject}” will be hidden from public discovery and this report will be resolved.`
              : decision === "dismiss"
                ? "This report will be closed without hiding the content."
                : "This report will be marked resolved. The content will stay visible."
          }
          busy={busy}
          onCancel={() => setDecision(null)}
          onConfirm={async () => {
            await onAction(report.report_id, decision, reason);
            setDecision(null);
          }}
        />
      )}
    </section>
  );
}
function AccountDetail({ account, currentUser, busy, onUpdate, onClose }) {
  const [role, setRole] = useState(account.role),
    [reason, setReason] = useState(""),
    [change, setChange] = useState(null);
  const self = String(account.user_id) === currentUser.userId;
  const locked = self || account.account_status === "deactivated";
  return (
    <section
      className="community-card community-detail"
      aria-label="Account details"
    >
      <div className="community-card-heading">
        <div className="community-person">
          <span className="community-avatar">{account.name.slice(0, 1)}</span>
          <div>
            <h2>{account.name}</h2>
            <p>{account.email}</p>
          </div>
        </div>
        <button
          className="community-secondary"
          aria-label="Close account details"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <Badge value={account.account_status} />
      <p className="community-muted">Current role: {roleName(account.role)}</p>
      {self ? (
        <p>Your account. Another administrator must change your access.</p>
      ) : locked ? (
        <p>This account is deactivated and cannot be changed here.</p>
      ) : (
        <>
          <fieldset className="community-role-options">
            <legend>Account role</legend>
            {[
              ["student", "User", "Discover, teach, book and review sessions."],
              [
                "moderator",
                "Moderator",
                "Review reports and hide reported content.",
              ],
              [
                "admin",
                "Platform administrator",
                "Manage reports, account roles and restrictions.",
              ],
            ].map(([value, title, description]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="account-role"
                  value={value}
                  checked={role === value}
                  onChange={() => setRole(value)}
                  disabled={busy}
                />
                <span>
                  <strong>{title}</strong>
                  <small>{description}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <label htmlFor="account-reason">Reason for the change</label>
          <textarea
            id="account-reason"
            placeholder="Explain why this access change is needed."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={5}
            maxLength={1000}
            disabled={busy}
          />
          <div className="community-actions">
            <button
              disabled={
                busy || role === account.role || reason.trim().length < 5
              }
              onClick={() => setChange({ role })}
            >
              Save role
            </button>
            <button
              className={
                account.account_status === "active"
                  ? "community-danger"
                  : "community-secondary"
              }
              disabled={busy || reason.trim().length < 5}
              onClick={() =>
                setChange({
                  accountStatus:
                    account.account_status === "active"
                      ? "restricted"
                      : "active",
                })
              }
            >
              {account.account_status === "active"
                ? "Restrict account"
                : "Reactivate account"}
            </button>
          </div>
          <p className="community-field-help">
            Access changes sign this person out of their existing sessions.
          </p>
        </>
      )}
      {change && (
        <Confirmation
          title={
            change.role
              ? `Change role to ${roleName(change.role)}?`
              : change.accountStatus === "restricted"
                ? "Restrict this account?"
                : "Reactivate this account?"
          }
          description={`${account.name}'s access will change and existing login sessions will be signed out. Your reason will be recorded.`}
          busy={busy}
          onCancel={() => setChange(null)}
          onConfirm={async () => {
            await onUpdate(account.user_id, { ...change, reason });
            setChange(null);
          }}
        />
      )}
    </section>
  );
}
export default function Community() {
  const location = useLocation(),
    navigate = useNavigate();
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const [options, setOptions] = useState({ listings: [], reviews: [] }),
    [reports, setReports] = useState([]),
    [actions, setActions] = useState([]),
    [accounts, setAccounts] = useState([]);
  const [reason, setReason] = useState(""),
    [category, setCategory] = useState(""),
    [submitted, setSubmitted] = useState(false),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("open"),
    [selectedReport, setSelectedReport] = useState(null),
    [selectedAccount, setSelectedAccount] = useState(null);
  const moderation = location.pathname === "/moderation",
    administration = location.pathname === "/administration";
  const params = new URLSearchParams(location.search),
    targetType = params.get("type") === "review" ? "review" : "listing",
    targetId = params.get("id") || "";
  const staff = user && ["moderator", "admin"].includes(user.role),
    allowed =
      user &&
      (!moderation || staff) &&
      (!administration || user.role === "admin");
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      setMessage("");
      setSearch("");
      setSubmitted(false);
      try {
        const { user: current } = await communityApi("/api/auth/me");
        if (cancelled) return;
        setUser(current);
        if (
          (moderation && !["moderator", "admin"].includes(current.role)) ||
          (administration && current.role !== "admin")
        )
          return;
        if (moderation) {
          const [queue, history] = await Promise.all([
            communityApi("/api/moderation/reports"),
            communityApi("/api/moderation/actions"),
          ]);
          if (!cancelled) {
            setReports(queue.reports);
            setActions(history.actions);
            setSelectedReport(null);
          }
        } else if (administration) {
          const data = await communityApi("/api/admin/users");
          if (!cancelled) {
            setAccounts(data.users);
            setSelectedAccount(null);
          }
        } else {
          const [targets, own] = await Promise.all([
            targetId
              ? communityApi(
                  `/api/report-options?targetId=${encodeURIComponent(targetId)}`,
                )
              : Promise.resolve({ listings: [], reviews: [] }),
            communityApi("/api/reports"),
          ]);
          if (!cancelled) {
            setOptions(targets);
            setReports(own.reports);
          }
        }
      } catch (problem) {
        if (!cancelled) setError(problem.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [moderation, administration, targetId]);
  async function act(task) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await task();
      return true;
    } catch (problem) {
      setError(problem.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function reportAction(id, action, decisionReason) {
    return act(async () => {
      const result = await communityApi(
        `/api/moderation/reports/${id}`,
        "PATCH",
        { action, reason: decisionReason },
      );
      setMessage(result.message);
      const [queue, history] = await Promise.all([
        communityApi("/api/moderation/reports"),
        communityApi("/api/moderation/actions"),
      ]);
      setReports(queue.reports);
      setActions(history.actions);
    });
  }
  function updateAccount(id, change) {
    return act(async () => {
      const result = await communityApi(
        `/api/admin/users/${id}`,
        "PATCH",
        change,
      );
      setMessage(result.message);
      setAccounts((await communityApi("/api/admin/users")).users);
    });
  }
  const visibleReports = reports.filter(
    (r) =>
      (filter === "all" || (filter === "closed" ? closed(r) : !closed(r))) &&
      `${r.subject} ${r.reason} ${r.report_id}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const activeReport =
    reports.find((r) => r.report_id === selectedReport) || visibleReports[0];
  const visibleAccounts = accounts.filter((a) =>
    `${a.name} ${a.email} ${roleName(a.role)}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const account = accounts.find((a) => a.user_id === selectedAccount);
  const target = options[
    targetType === "listing" ? "listings" : "reviews"
  ].find((item) => String(item.id) === targetId);
  return (
    <div className="community-page">
      <NavBar />
      <main className="community-main">
        <div className="community-title-row">
          <div>
            <p className="community-eyebrow">SKILLTRADE / COMMUNITY & TRUST</p>
            <h1>
              {administration
                ? "Platform administration"
                : moderation
                  ? "Moderation reports"
                  : "Your reports"}
            </h1>
            <p className="community-muted">
              {administration
                ? "Manage access while keeping your community protected."
                : moderation
                  ? "Review each concern in context and record a clear decision."
                  : "A safer community starts with looking out for each other."}
            </p>
          </div>
          {user && (
            <div className="community-identity">
              <span className="community-avatar">{user.name.slice(0, 1)}</span>
              <span>
                {user.name}
                <small>{roleName(user.role)}</small>
              </span>
              <button
                className="community-text-button"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await communityApi("/api/auth/logout", "POST");
                    navigate("/login");
                  })
                }
              >
                Log out
              </button>
            </div>
          )}
        </div>
        {user && (
          <nav className="community-tabs" aria-label="Community tools">
            <Link
              to="/community"
              aria-current={!moderation && !administration ? "page" : undefined}
            >
              Your reports
            </Link>
            {staff && (
              <Link
                to="/moderation"
                aria-current={moderation ? "page" : undefined}
              >
                Moderation
              </Link>
            )}
            {user.role === "admin" && (
              <Link
                to="/administration"
                aria-current={administration ? "page" : undefined}
              >
                Account management
              </Link>
            )}
          </nav>
        )}
        {error && (
          <p className="community-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="community-success" role="status">
            {message}
          </p>
        )}
        {loading ? (
          <p role="status">Loading community tools…</p>
        ) : !user ? (
          <Link to="/login">Log in to continue</Link>
        ) : !allowed ? (
          <section className="community-card">
            <h2>Access restricted</h2>
            <p>Your account does not have permission to open this page.</p>
            <Link to="/community">Go to your reports</Link>
          </section>
        ) : administration ? (
          <>
            <div className="community-stats">
              <div>
                <strong>{accounts.length}</strong>
                <span>Accounts</span>
              </div>
              <div>
                <strong>
                  {accounts.filter((a) => a.account_status === "active").length}
                </strong>
                <span>Active accounts</span>
              </div>
              <div>
                <strong>
                  {accounts.filter((a) => a.role !== "student").length}
                </strong>
                <span>Staff members</span>
              </div>
            </div>
            <label className="community-search-label">
              Search accounts
              <input
                type="search"
                placeholder="Search by name, email or role"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div
              className={`community-workspace ${account ? "" : "without-detail"}`}
            >
              <section className="community-card community-directory">
                <div className="community-section-heading">
                  <h2>Community accounts</h2>
                  <span>{visibleAccounts.length} results</span>
                </div>
                {visibleAccounts.length ? (
                  visibleAccounts.map((a) => (
                    <button
                      key={a.user_id}
                      className={`community-account-row ${selectedAccount === a.user_id ? "is-selected" : ""}`}
                      onClick={() => setSelectedAccount(a.user_id)}
                      aria-pressed={selectedAccount === a.user_id}
                    >
                      <span className="community-avatar">
                        {a.name.slice(0, 1)}
                      </span>
                      <span className="community-account-name">
                        <strong>
                          {a.name}
                          {String(a.user_id) === user.userId ? " · You" : ""}
                        </strong>
                        <small>{a.email}</small>
                      </span>
                      <span className="community-role-label">
                        {roleName(a.role)}
                      </span>
                      <Badge value={a.account_status} />
                      <span aria-hidden="true">›</span>
                    </button>
                  ))
                ) : (
                  <Empty title="No matching accounts">
                    Try another name or email.
                  </Empty>
                )}
              </section>
              {account && (
                <AccountDetail
                  key={account.user_id}
                  account={account}
                  currentUser={user}
                  busy={busy}
                  onUpdate={updateAccount}
                  onClose={() => setSelectedAccount(null)}
                />
              )}
            </div>
          </>
        ) : moderation ? (
          <>
            <div className="community-stats">
              <div>
                <strong>{reports.filter((r) => !closed(r)).length}</strong>
                <span>Needs review</span>
              </div>
              <div>
                <strong>{reports.filter(closed).length}</strong>
                <span>Closed reports</span>
              </div>
              <div>
                <strong>{actions.length}</strong>
                <span>Recent staff actions</span>
              </div>
            </div>
            <div className="community-toolbar">
              <div className="community-segments" aria-label="Report status">
                {[
                  ["open", "Needs review"],
                  ["closed", "Closed"],
                  ["all", "All reports"],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    className={filter === value ? "is-selected" : ""}
                    aria-pressed={filter === value}
                    onClick={() => {
                      setFilter(value);
                      setSelectedReport(null);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="community-search-label">
                Search reports
                <input
                  type="search"
                  placeholder="Search by listing, concern or report number"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setSelectedReport(null);
                  }}
                />
              </label>
            </div>
            {visibleReports.length ? (
              <div className="community-workspace">
                <section className="community-card community-queue">
                  <h2>Report queue</h2>
                  {visibleReports.map((r) => (
                    <button
                      className={`community-report-row ${activeReport?.report_id === r.report_id ? "is-selected" : ""}`}
                      key={r.report_id}
                      onClick={() => setSelectedReport(r.report_id)}
                      aria-pressed={activeReport?.report_id === r.report_id}
                    >
                      <span className="community-row-meta">
                        #{r.report_id} · {contentType(r)} ·{" "}
                        {dateLabel(r.created_at)}
                      </span>
                      <strong>{r.subject}</strong>
                      <span className="community-excerpt">{r.reason}</span>
                      <Badge value={r.status} />
                    </button>
                  ))}
                </section>
                <ReportDetail
                  key={activeReport.report_id}
                  report={activeReport}
                  busy={busy}
                  onAction={reportAction}
                />
              </div>
            ) : (
              <section className="community-card">
                <Empty
                  title={
                    filter === "open" && !search
                      ? "No open reports. You’re up to date."
                      : "No matching reports"
                  }
                >
                  New concerns will appear here when someone submits a report.
                </Empty>
              </section>
            )}
            <section className="community-card community-activity">
              <h2>Recent staff actions</h2>
              {actions.length ? (
                <ol>
                  {actions.map((a) => (
                    <li key={a.action_id}>
                      <span className="community-avatar">
                        {a.actor_name.slice(0, 1)}
                      </span>
                      <div>
                        <strong>{a.actor_name}</strong>
                        <span> · {a.type.replaceAll("_", " ")}</span>
                        <p>{a.reason}</p>
                        <small>{dateLabel(a.created_at)}</small>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="community-muted">No staff actions yet.</p>
              )}
            </section>
          </>
        ) : (
          <div className="community-grid">
            <section className="community-card">
              {submitted ? (
                <Empty title="Report submitted">
                  Your concern is in the moderation queue. You can track its
                  status in Your reports.
                </Empty>
              ) : target ? (
                <>
                  <p className="community-eyebrow">
                    REPORT THIS {targetType.toUpperCase()}
                  </p>
                  <h2>Tell us what happened</h2>
                  <div className="community-evidence">
                    <h3>{target.label}</h3>
                    {target.author && <p>Offered by {target.author}</p>}
                    {target.description && <p>{target.description}</p>}
                  </div>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      act(async () => {
                        const result = await communityApi(
                          "/api/reports",
                          "POST",
                          {
                            targetType,
                            targetId,
                            reason: `${category}: ${reason.trim()}`,
                          },
                        );
                        setMessage(
                          `Report #${result.report.report_id} submitted. A moderator can now review it.`,
                        );
                        setSubmitted(true);
                        setReports(
                          (await communityApi("/api/reports")).reports,
                        );
                      });
                    }}
                  >
                    <label htmlFor="report-category">
                      Reason for reporting
                    </label>
                    <select
                      id="report-category"
                      required
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      disabled={busy}
                    >
                      <option value="">Choose a reason</option>
                      {[
                        "Misleading information",
                        "Inappropriate content",
                        "Safety concern",
                        "Spam",
                        "Other",
                      ].map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                    <label htmlFor="report-description">
                      What is your concern?
                    </label>
                    <textarea
                      id="report-description"
                      placeholder="Describe what happened so a moderator can understand the concern."
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      required
                      minLength={5}
                      maxLength={900}
                      disabled={busy}
                    />
                    <p className="community-field-help">
                      Reports are reviewed by community staff. Your name is not
                      shown on the reported listing.
                    </p>
                    <button
                      disabled={busy || !category || reason.trim().length < 5}
                    >
                      {busy ? "Submitting…" : "Submit report"}
                    </button>
                  </form>
                </>
              ) : (
                <Empty
                  title={
                    targetId
                      ? "This content is unavailable"
                      : "Report from the content itself"
                  }
                >
                  {targetId
                    ? "It may have been removed or hidden."
                    : "Open a skill in Explore and choose “Report listing”. The correct listing will be attached automatically."}
                  <br />
                  <Link className="community-link-button" to="/explore">
                    Explore skills →
                  </Link>
                </Empty>
              )}
            </section>
            <section className="community-card">
              <h2>Your reports</h2>
              <p className="community-muted">
                Follow the status of concerns you have submitted.
              </p>
              {reports.length ? (
                reports.map((r) => (
                  <article className="community-own-report" key={r.report_id}>
                    <div className="community-card-heading">
                      <strong>Report #{r.report_id}</strong>
                      <Badge value={r.status} />
                    </div>
                    <p>{r.reason}</p>
                    <small>{dateLabel(r.created_at)}</small>
                  </article>
                ))
              ) : (
                <p>You haven’t submitted any reports.</p>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
