import { normalizeAvailability } from '../services/availability';

import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import styles from '../styles/review_listing.module.css';
import NavBar from '../components/NavBar';
import guitarIcon from '../styles/icons/guitar.svg';
import skateIcon from '../styles/icons/skate.svg';
import greyCircle from '../styles/icons/Ellipse-1.svg';
import whiteCircle from '../styles/icons/Ellipse.svg';
import { useCurrentUser } from '../user/CurrentUser';

const MOCK_CURRENT_USER = {
  id: 1,
  name: 'Alex Test',
  city: 'Calgary'
};

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const POINTS_PER_HOUR = 15;

const CATEGORIES = {
  photography: 'Photography',
  music: 'Music',
  sports: 'Sports & movement',
  food: 'Food & drink',
  art: 'Art',
  languages: 'Languages',
  technology: 'Technology',
  other: 'Other',
};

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

function getPreviewImage(listing) {
  if (listing.image_url) return listing.image_url;

  const rawCategory =
    typeof listing.category === 'string'
      ? listing.category
      : listing.category?.name || listing.category_name || '';
  const normalizedKey = rawCategory.trim().toLowerCase();

  if (normalizedKey && CATEGORY_FALLBACK_IMAGES[normalizedKey]) {
    return CATEGORY_FALLBACK_IMAGES[normalizedKey];
  }

  const categoryId = listing.category_id ?? listing.category?.category_id;
  if (categoryId != null && CATEGORY_ID_FALLBACK_IMAGES[Number(categoryId)]) {
    return CATEGORY_ID_FALLBACK_IMAGES[Number(categoryId)];
  }

  return DEFAULT_SKILL_IMAGE;
}

const CATEGORY_ICONS = {
  music: guitarIcon,
  sports: skateIcon
};

const DIFFICULTIES = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced'
};

const SKILL_ROUTE = '/teach';
const AVAILABILITY_ROUTE = '/teach/availability';
const MEETING_ROUTE = '/teach/meeting-details';

function getPoints(minutes) {
  const points = (minutes / 60) * POINTS_PER_HOUR;
  return Number.isInteger(points) ? points : points.toFixed(1);
}

function formatTime(value) {
  return new Date(`1970-01-01T${value}`).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit'
  });
}

function describeFormat(format, city) {
  const place = typeof city === 'string' && city.trim() ? city.trim() : 'Calgary';
  if (format === 'online') return 'Online';
  if (format === 'both') return `In person in ${place} & online`;
  if (format === 'in-person') return `In person in ${place}`;
  return 'Not specified';
}

export default function ReviewListing({ currentUser: providedCurrentUser }) {
  const signedInUser = useCurrentUser();
  const currentUser = providedCurrentUser ?? (signedInUser
    ? { id: signedInUser.userId, name: signedInUser.name, city: signedInUser.city }
    : MOCK_CURRENT_USER);
  const location = useLocation();
  const navigate = useNavigate();

  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState('');

  const {
    skill,
    duration,
    availability,
    meetingLocations
  } = location.state ?? {};

  // Keep all listing information together so each Edit link
  // can pass it to the page being edited.
  const editState = {
    skill,
    duration,
    availability,
    meetingLocations
  };

  const listing = {
    ...(skill ?? {}),
    image_url: skill?.image_url ?? null,
    duration: duration ?? null,
    availability: normalizeAvailability(availability, duration ?? 60),
    meetingLocations: (meetingLocations ?? []).map((item) => ({
      name: item.name,
      details: item.note ?? item.details ?? ''
    }))
  };

  const categoryKey = String(listing.category ?? '').toLowerCase();
  const categoryLabel =
    CATEGORIES[categoryKey] ?? listing.category ?? 'Other';

  const difficultyLabel =
    DIFFICULTIES[listing.difficulty] ?? 'Not specified';

  const icon = CATEGORY_ICONS[categoryKey];
  const previewImage = getPreviewImage(listing);
  const hasCustomImage = Boolean(listing.image_url);

  const points = !listing.isCommunity && listing.duration
    ? getPoints(listing.duration)
    : 0;

  const availabilityLines = DAYS
    .filter((day) => listing.availability[day]?.length)
    .map((day) => ({
      day,
      intervals: listing.availability[day].map((interval) => ({
        start: formatTime(interval.start_time),
        end: formatTime(interval.end_time)
      }))
    }));

  const hasAvailability = availabilityLines.length > 0;
  const hasLocations = listing.meetingLocations.length > 0;

  async function handlePublish() {
    setIsPublishing(true);
    setPublishError('');

    const payload = {
      teacher_id: currentUser.id,
      title: listing.title,
      description: listing.description,
      category: listing.category,
      difficulty: listing.difficulty,
      experience_level: null,
      format: listing.format,
      image_url: listing.image_url || null,
      duration_minutes: Number(listing.duration),
      point_cost: Number(points),
      is_community: listing.isCommunity === true,
      availability: listing.availability,
      meetingLocations: listing.meetingLocations
    };

    try {
      const response = await fetch('/api/listings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-SkillTrade-Request': '1',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Could not publish your listing.');
      }

      // The listing is saved. Go to Explore to see it.
      navigate('/explore');
    } catch (error) {
      setPublishError(
        error.message || 'Something went wrong. Please try again.'
      );
    } finally {
      setIsPublishing(false);
    }
  }

  return (
    <>
      <NavBar />

      <main className={styles.page}>
        <div className={styles.container}>

          <header className={styles.header}>
            <p className={styles.eyebrow}>READY TO SHARE?</p>
            <h1 className={styles.title}>Review your listing</h1>
            <p className={styles.subtitle}>
              Check all your details before publishing your skill
              to the SkillTrade community.
            </p>
          </header>

          <div className={styles.layout}>

            {/* Listing preview */}
            <article className={styles.preview} aria-label="Listing preview">
              <div
                className={styles.banner}
                style={{
                  backgroundImage: `url(${previewImage})`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                }}
              >
                {!hasCustomImage && (
                  <>
                    <img className={styles.bannerGrey} src={greyCircle} alt="" />
                    <img className={styles.bannerWhite} src={whiteCircle} alt="" />

                    {icon && (
                      <img className={styles.bannerIcon} src={icon} alt="" />
                    )}
                  </>
                )}

                <span className={styles.bannerLabel}>
                  {categoryLabel}
                </span>
              </div>

              <div className={styles.previewBody}>
                <h2 className={styles.previewTitle}>
                  {listing.title || 'Untitled skill'}
                </h2>

                <p className={styles.previewMeta}>
                  {currentUser.name} · {describeFormat(
                    listing.format,
                    currentUser.city
                  )}
                </p>

                <p className={styles.previewTags}>
                  {difficultyLabel}
                </p>

                <p className={styles.previewPoints}>
                  {listing.isCommunity ? 'Free community session' : `${points} teaching points`}
                </p>
              </div>
            </article>

            {/* Listing details */}
            <div className={styles.details}>

              {/* Skill information */}
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>
                    Skill information
                  </h2>

                  <Link
                    className={styles.editLink}
                    to={SKILL_ROUTE}
                    state={editState}
                  >
                    Edit
                  </Link>
                </div>

                <p className={styles.cardText}>
                  <strong>Title:</strong> {listing.title || 'Not provided'}
                </p>

                <p className={styles.cardText}>
                  <strong>Category:</strong> {categoryLabel}
                </p>

                <p className={styles.cardText}>
                  <strong>Difficulty:</strong> {difficultyLabel}
                </p>

                <p className={styles.cardText}>
                  <strong>Format:</strong>{' '}
                  {describeFormat(listing.format, currentUser.city)}
                </p>

                <p className={styles.cardText}>
                  <strong>Description:</strong>{' '}
                  {listing.description || 'No description provided.'}
                </p>

                <p className={styles.cardText}>
                  <strong>Cover photo:</strong>{' '}
                  {listing.image_url
                    ? listing.image_url.startsWith('data:')
                      ? 'Uploaded image file'
                      : listing.image_url
                    : 'Using category default'}
                </p>
              </section>

              {/* Availability */}
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>
                    Availability & points
                  </h2>

                  <Link
                    className={styles.editLink}
                    to={AVAILABILITY_ROUTE}
                    state={editState}
                  >
                    Edit
                  </Link>
                </div>

                {hasAvailability ? (
                  <>
                    {availabilityLines.map(({ day, intervals }) => (
                      <p className={styles.cardText} key={day}>
                        <strong>{day}:</strong>{' '}
                        {intervals
                          .map(({ start, end }) => `${start} – ${end}`)
                          .join(', ')}
                      </p>
                    ))}

                    <p className={`${styles.cardText} ${styles.cardSummary}`}>
                      {listing.duration} minutes · {listing.isCommunity ? 'Free community session' : `${points} teaching points`}
                    </p>
                  </>
                ) : (
                  <p className={styles.cardText}>
                    Select your days and add at least one availability interval.{' '}
                    <Link className={styles.inlineLink} to={AVAILABILITY_ROUTE} state={{ skill: listing, duration: listing.duration, availability: listing.availability }}>
                      Add availability
                    </Link>
                  </p>
                )}
              </section>

              {/* Meeting locations */}
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>
                    {listing.format === 'online' ? 'Online meeting' : 'Meeting locations'}
                  </h2>

                  {listing.format !== 'online' && <Link
                    className={styles.editLink}
                    to={MEETING_ROUTE}
                    state={editState}
                  >
                    Edit
                  </Link>}
                </div>

                {listing.format === 'online' ? <p className={styles.cardText}>Provide an HTTPS meeting link when you accept a booking.</p> : hasLocations ? (
                  listing.meetingLocations.map(({ name, details }, index) => (
                    <p className={styles.cardText} key={`${name}-${index}`}>
                      <strong>{name}</strong>
                      {details && ` · ${details}`}
                    </p>
                  ))
                ) : (
                  <p className={styles.cardText}>
                    Add at least one place to meet.{' '}
                    <Link className={styles.inlineLink} to={MEETING_ROUTE} state={{ skill: listing, duration: listing.duration, availability: listing.availability }}>
                      Add location
                    </Link>
                  </p>
                )}
              </section>

            </div>
          </div>

          {publishError && (
            <p role="alert" className={styles.cardText}>
              {publishError}
            </p>
          )}

          <button
            type="button"
            className={styles.publishButton}
            onClick={handlePublish}
            disabled={
              isPublishing ||
              !listing.title ||
              !duration ||
              !hasAvailability ||
              (listing.format !== 'online' && !hasLocations)
            }
          >
            {isPublishing ? 'Publishing...' : 'Publish skill'}
          </button>

        </div>
      </main>
    </>
  );
}