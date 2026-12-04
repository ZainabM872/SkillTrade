import { fetchSessions } from '../services/sessions';
import { useEffect, useMemo, useState } from 'react';
import styles from '../styles/sessions.module.css';
import NavBar from '../components/NavBar';
import greyCircle from '../styles/icons/Ellipse-1.svg'; // change to your file names
import whiteCircle from '../styles/icons/Ellipse.svg';
import { useNavigate } from 'react-router-dom';

const TIME_FILTERS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
];

const ROLE_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'learning', label: 'Learning' },
  { value: 'teaching', label: 'Teaching' },
];

const ROLE_LABELS = { learning: 'Learning', teaching: 'Teaching' };
const STATUS_LABELS = {
  confirmed: 'Confirmed',
  pending: 'Pending',
  requested: 'Requested',
  cancelled: 'Cancelled',
  completed: 'Completed',
};

const TIME_OPTIONS = { hour: 'numeric', minute: '2-digit' };

// format the timestamps
function formatWhen(startsAt, endsAt) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const dateOptions = { month: 'long', day: 'numeric' };
  if (start.getFullYear() !== new Date().getFullYear()) dateOptions.year = 'numeric';

  const date = start.toLocaleDateString('en-US', dateOptions);
  const from = start.toLocaleTimeString('en-US', TIME_OPTIONS);
  const to = end.toLocaleTimeString('en-US', TIME_OPTIONS);
  return `${date} · ${from}–${to}`;
}

function formatOtherPerson({ role, otherPerson }) {
  return role === 'teaching' ? `with ${otherPerson.name}` : otherPerson.name;
}

function FilterGroup({ label, options, value, onChange }) {
  return (
    <div className={styles.filterGroup} role="group" aria-label={label}>
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isActive}
            className={`${styles.pill}${isActive ? ` ${styles.active}` : ''}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const CATEGORY_FALLBACK_IMAGES = {
  music:
    'https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=800&q=80',
  art:
    'https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=800&q=80',
  'sports & movement':
    'https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=800&q=80',
  sports:
    'https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=800&q=80',
  'food & drink':
    'https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=800&q=80',
  food:
    'https://images.unsplash.com/photo-1556910103-1c02745aae4d?auto=format&fit=crop&w=800&q=80',
  languages:
    'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=800&q=80',
  technology:
    'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=800&q=80',
  photography:
    'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=800&q=80',
};

const CATEGORY_ID_FALLBACK_IMAGES = {
  1: CATEGORY_FALLBACK_IMAGES.photography,
  2: CATEGORY_FALLBACK_IMAGES.music,
  3: CATEGORY_FALLBACK_IMAGES.art,
  4: CATEGORY_FALLBACK_IMAGES['sports & movement'],
  5: CATEGORY_FALLBACK_IMAGES['food & drink'],
  6: CATEGORY_FALLBACK_IMAGES.languages,
  7: CATEGORY_FALLBACK_IMAGES.technology,
};

const DEFAULT_SKILL_IMAGE =
  'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=800&q=80';

function getSessionImage(session) {
  const url = typeof session?.imageUrl === 'string' ? session.imageUrl.trim() : '';
  if (url) return url;

  const key = (session?.category?.label || session?.category?.id || '')
    .toString()
    .trim()
    .toLowerCase();
  if (key && CATEGORY_FALLBACK_IMAGES[key]) return CATEGORY_FALLBACK_IMAGES[key];

  if (
    session?.categoryId != null &&
    CATEGORY_ID_FALLBACK_IMAGES[Number(session.categoryId)]
  ) {
    return CATEGORY_ID_FALLBACK_IMAGES[Number(session.categoryId)];
  }

  return DEFAULT_SKILL_IMAGE;
}

function CategoryThumb({ session }) {
  const src = getSessionImage(session);
  return (
    <div className={styles.thumb} style={{ position: 'relative', overflow: 'hidden' }}>
      <img
        src={src}
        alt=""
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block',
        }}
      />
      {session.icon && <img className={styles.thumbIcon} src={session.icon} alt="" />}
    </div>
  );
}

function SessionCard({ session, onView }) {
  const { title, icon, role, status, startsAt, endsAt, location, category } = session;
  return (
    <article className={styles.card}>
      <CategoryThumb session={session} />

      <div className={styles.cardBody}>
        <p className={styles.cardMeta}>
          {ROLE_LABELS[role]} · {STATUS_LABELS[status] ?? status}
        </p>
        <h2 className={styles.cardTitle}>{title}</h2>
        <p className={styles.cardPerson}>{formatOtherPerson(session)}</p>
        <p className={styles.cardDetails}>
          {formatWhen(startsAt, endsAt)}
          {location && (
            <>
              <br />
              {location}
            </>
          )}
        </p>
      </div>

      <button type="button" className={styles.viewButton} onClick={() => onView?.(session)}>
        View session
      </button>
    </article>
  );
}

/* ---------- Page ---------- */

export default function SessionsPage() {
  const navigate = useNavigate();
  const [when, setWhen] = useState('upcoming');
  const [role, setRole] = useState('all');
  const [allSessions, setAllSessions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchSessions()
      .then((data) => !cancelled && setAllSessions(data))
      .catch((err) => !cancelled && setError(err))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const sessions = useMemo(() => {
    const now = Date.now();
    return allSessions
      .filter((s) => {
        const isUpcoming = new Date(s.endsAt).getTime() >= now;
        return when === 'upcoming'
          ? isUpcoming && s.status !== 'cancelled'
          : !isUpcoming || s.status === 'cancelled';
      })
      .filter((s) => role === 'all' || s.role === role)
      .sort((a, b) => {
        const diff = new Date(a.startsAt) - new Date(b.startsAt);
        return when === 'upcoming' ? diff : -diff;
      });
  }, [allSessions, when, role]);

  return (
    <>
      <NavBar />

      <main className={styles.page}>
        <div className={styles.container}>
          <header className={styles.header}>
            <p className={styles.eyebrow}>Make time for something new</p>
            <h1 className={styles.title}>Your sessions</h1>
            <p className={styles.subtitle}>Your plans to learn, teach, and connect.</p>
          </header>

          <div className={styles.filters}>
            <FilterGroup label="Time" options={TIME_FILTERS} value={when} onChange={setWhen} />
            <FilterGroup label="Role" options={ROLE_FILTERS} value={role} onChange={setRole} />
          </div>

          <section className={styles.list} aria-live="polite" aria-busy={isLoading}>
            {isLoading && <p className={styles.status}>Loading your sessions…</p>}

            {error && (
              <p className={styles.status} role="alert">
                We couldn’t load your sessions. Refresh the page to try again.
              </p>
            )}

            {!isLoading && !error && sessions.length === 0 && (
              <p className={styles.status}>
                {when === 'upcoming'
                  ? 'No upcoming sessions yet. Explore skills to book your first one.'
                  : 'No past sessions to show.'}
              </p>
            )}

            {sessions.map((session) => (
              <SessionCard
                key={session.id}
                session={session}
                onView={(s) => navigate(`/sessions/${s.id}`)}
              />
            ))}
            </section>

          <aside className={styles.note}>
            <h3 className={styles.noteHeading}>A little preparation goes a long way</h3>
            <p className={styles.noteText}>
              Check the meeting instructions and arrive on time. Cancel or reschedule at least 48
              hours in advance.
            </p>
          </aside>
        </div>
      </main>
    </>
  );
}