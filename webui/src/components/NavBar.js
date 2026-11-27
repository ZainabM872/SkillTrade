import { Link, NavLink } from "react-router-dom";
import styles from "../styles/navbar.module.css";
import Bell from "../styles/icons/Notification.svg";
import Sparkle from "../styles/icons/NavBar-Sparkle.svg";
import { getUserInitials, useCurrentUser } from "../user/CurrentUser";

const NAV_LINKS = [
  {
    to: "/",
    label: (
      <>
        <span className={styles.skillText}>skill</span>
        <span className={styles.tradeText}>Trade</span>
      </>
    ),
    end: true,
  },
  { to: "/homepage", label: "Home" },
  { to: "/explore", label: "Explore" },
  { to: "/sessions", label: "Sessions" },
  { to: "/teach", label: "Teach a skill" },
];

export default function NavBar() {
  const currentUser = useCurrentUser();

  return (
    <div className={styles.headerRow}>
      {NAV_LINKS.map(({ to, label, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `${styles.navItem}${isActive ? ` ${styles.navActive}` : ""}`
          }
        >
          <span className={styles.navLabel}>{label}</span>
        </NavLink>
      ))}

      <div className={styles.pointsFaq}>
        <img className={styles.sparkleIcon} src={Sparkle} alt="" />
        <span className={styles.pointsBalance}>
          {currentUser ? currentUser.points : "—"} points
        </span>
      </div>

      <div className={styles.headerActions}>
        <Link
          to="/notifications"
          className={styles.notificationButton}
          aria-label="Notifications"
        >
          <img className={styles.bellIcon} src={Bell} alt="" />
        </Link>

        <Link to="/profile" className={styles.profileButton} aria-label="Your profile">
          <span className={styles.profileInitials}>
            {currentUser ? getUserInitials(currentUser.name) : ""}
          </span>
        </Link>
      </div>
    </div>
  );
}
