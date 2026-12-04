import { useState, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import styles from '../styles/teach.module.css';
import NavBar from '../components/NavBar';
import '../styles/required.css';
import RequiredAsterisk from '../components/RequiredAsterisk';
// Temporary data (replace with backend response)
const MOCK_CURRENT_USER = { id: 'usr_001', name: 'Sara Moon' };

const CATEGORIES = [
  { value: 'music', label: 'Music' },
  { value: 'sports', label: 'Sports & movement' },
  { value: 'food', label: 'Food & drink' },
  { value: 'art', label: 'Art' },
  { value: 'languages', label: 'Languages' },
  { value: 'technology', label: 'Technology' },
];

const INITIAL_FORM = {
  title: '',
  category: '',
  difficulty: 'beginner',
  description: '',
  format: 'in-person',
  isCommunity: false,
  image_url: '',
};

const DIFFICULTIES = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' },
];

const SESSION_FORMATS = [
  { value: 'in-person', label: 'In person' },
  { value: 'online', label: 'Online' },
  { value: 'both', label: 'Both' },
];

const POINTS_PER_HOUR = 15;

const NEXT_ROUTE = '/teach/availability';
const TEACHING_FAQ_ROUTE = '/teaching-faq';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

function validate(form) {
  const errors = {};
  if (!form.title.trim()) errors.title = 'Add a title for your skill.';
  if (!form.category) errors.category = 'Choose a category.';
  if (!form.difficulty) errors.difficulty = 'Choose a difficulty.';
  if (!form.description.trim()) errors.description = 'Add a short description.';

  const imageVal = (form.image_url || '').trim();
  if (
    imageVal &&
    !/^https?:\/\/.+/i.test(imageVal) &&
    !imageVal.startsWith('data:image/')
  ) {
    errors.image_url = 'Enter a valid http(s) image URL or upload an image file.';
  }

  return errors;
}

function SparkleIcon() {
  return (
    <svg
      className={styles.sparkle}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
    </svg>
  );
}

// Label + control + error message
function Field({ id, label, required = false, error, children }) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {required && <RequiredAsterisk />}
      </label>
      {children}
      {error && (
        <p className={styles.error} id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/* ---------- Page ---------- */

export default function Teach({ currentUser = MOCK_CURRENT_USER }) {
  const location = useLocation();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  // Get the existing skill if the user came here by clicking Edit
  const existingSkill = location.state?.skill;

  // Use the existing information when editing.
  // Otherwise, start with the default empty form.
  const [form, setForm] = useState(() => ({
    ...INITIAL_FORM,
    ...(existingSkill ?? {}),
    image_url: existingSkill?.image_url ?? '',
  }));

  const [errors, setErrors] = useState({});

  const clearError = (name) => {
    setErrors((prev) => {
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  const update = (name) => (event) => {
    const { value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    clearError(name);
  };

  const handleImageFileChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setErrors((prev) => ({
        ...prev,
        image_url: 'Please choose an image file (JPG, PNG, WebP, etc.).',
      }));
      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      setErrors((prev) => ({
        ...prev,
        image_url: 'Image must be smaller than 2 MB.',
      }));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, image_url: String(reader.result || '') }));
      clearError('image_url');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    setForm((prev) => ({ ...prev, image_url: '' }));
    clearError('image_url');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    // Continue to availability while preserving the skill information
    navigate(NEXT_ROUTE, {
      state: {
        skill: {
          ...form,
          title: form.title.trim(),
          description: form.description.trim(),
          image_url: form.image_url.trim() || null,
        },
      },
    });
  };

  // Props to connect a control with its error message for screen readers
  const a11y = (name, id) => ({
    id,
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `${id}-error` : undefined,
  });

  const isDataUrl = form.image_url.startsWith('data:');

  return (
    <>
      <NavBar />

      <main className={styles.page}>
        <div className={styles.container}>
          <header className={styles.header}>
            <p className={styles.eyebrow}>Share what you know</p>
            <h1 className={styles.title}>Teach a new skill</h1>
            <p className={styles.subtitle}>
              Your everyday knowledge could open a door for someone else.
            </p>
          </header>

          <div className={styles.layout}>
            <form className={`${styles.card} ${styles.formCard}`} onSubmit={handleSubmit} noValidate>
              <h2 className={styles.cardTitle}>Tell us about your skill</h2>

              <Field id="skill-title" label="Skill title" required error={errors.title}>
                <input
                  {...a11y('title', 'skill-title')}
                  className={styles.control}
                  type="text"
                  value={form.title}
                  onChange={update('title')}
                />
              </Field>

              <div className={styles.row}>
                <Field id="skill-category" label="Category" required error={errors.category}>
                  <select
                    {...a11y('category', 'skill-category')}
                    className={`${styles.control} ${styles.select}`}
                    value={form.category}
                    onChange={update('category')}
                  >
                    <option value="" disabled>
                      Choose a category
                    </option>
                    {CATEGORIES.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field id="skill-difficulty" label="Difficulty" required error={errors.difficulty}>
                  <select
                    {...a11y('difficulty', 'skill-difficulty')}
                    className={`${styles.control} ${styles.select}`}
                    value={form.difficulty}
                    onChange={update('difficulty')}
                  >
                    <option value="" disabled>
                      Choose a difficulty
                    </option>
                    {DIFFICULTIES.map(({ value, label }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <Field id="skill-description" label="Description" required error={errors.description}>
                <textarea
                  {...a11y('description', 'skill-description')}
                  className={`${styles.control} ${styles.textarea}`}
                  rows={1}
                  value={form.description}
                  onChange={update('description')}
                />
              </Field>

              <Field id="skill-image" label="Cover photo (optional)" error={errors.image_url}>
                <input
                  {...a11y('image_url', 'skill-image')}
                  className={styles.control}
                  type="url"
                  placeholder="Paste an image URL (https://...)"
                  value={isDataUrl ? '' : form.image_url}
                  onChange={update('image_url')}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  aria-label="Upload a cover photo"
                  className={styles.fileInput}
                  onChange={handleImageFileChange}
                />
                {form.image_url && (
                  <div className={styles.imagePreviewWrap}>
                    <img
                      src={form.image_url}
                      alt="Skill cover preview"
                      className={styles.imagePreview}
                    />
                    <button
                      type="button"
                      className={`${styles.pill} ${styles.removeImageButton}`}
                      onClick={handleRemoveImage}
                    >
                      Remove image
                    </button>
                  </div>
                )}
              </Field>

              <h2 className={`${styles.cardTitle} ${styles.formatTitle}`} id="format-heading">
                Session format
              </h2>

              <div className={styles.formatGroup} role="group" aria-labelledby="format-heading">
                {SESSION_FORMATS.map(({ value, label }) => {
                  const isActive = form.format === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={isActive}
                      className={`${styles.pill}${isActive ? ` ${styles.active}` : ''}`}
                      onClick={() => setForm((prev) => ({ ...prev, format: value }))}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <label
                className={`${styles.communityCard}${form.isCommunity ? ` ${styles.communityCardActive}` : ''}`}
                htmlFor="community-session"
              >
                <input
                  id="community-session"
                  className={styles.communityCheckbox}
                  type="checkbox"
                  checked={form.isCommunity}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      isCommunity: event.target.checked,
                    }))
                  }
                />
                <span className={styles.communityBody}>
                  <span className={styles.communityTitle}>Offer a free community session</span>
                  <span className={styles.communityHint}>
                    Volunteer your time for free. Learners spend no points, and neither of you earns or owes anything.
                  </span>
                </span>
              </label>
              <button type="submit" className={styles.submitButton}>
                Continue to availability
              </button>
            </form>

            <aside className={`${styles.card} ${styles.tipCard}`}>
              <h2 className={styles.tipTitle}>A little encouragement</h2>
              <p className={styles.tipText}>
                You don’t have to know everything. Start with a skill you enjoy and a clear plan
                for what someone will learn.
              </p>

              <p className={styles.highlight}>
                <SparkleIcon />
                <span>
                  {form.isCommunity
                    ? 'Volunteer your time. This session earns no points.'
                    : `Earn ${POINTS_PER_HOUR} points for every hour you teach.`}
                </span>
              </p>

              <Link className={styles.textLink} to={TEACHING_FAQ_ROUTE}>
                Read teaching tips ↗
              </Link>
            </aside>
          </div>
        </div>
      </main>
    </>
  );
}