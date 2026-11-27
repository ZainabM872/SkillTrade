import { Link, NavLink } from 'react-router-dom';
import styles from '../styles/navbar.module.css';
import { useAccountSummary, accountInitials } from '../hooks/AccountSummary';
import Bell from '../styles/icons/Notification.svg';
import Sparkle from '../styles/icons/NavBar-Sparkle.svg';

const NAV_LINKS = [
  { to: '/homepage', label: 'Home', end: true },
  { to: '/explore', label: 'Explore' },
  { to: '/sessions', label: 'Sessions' },
  { to: '/teach', label: 'Teach a skill' },
  { to: '/community', label: 'Community' },

];

// Staff links use the signed-in account role; API permissions still protect each page.
export default function NavBar() {
  const { account } = useAccountSummary();
  return (
    <div className={styles.headerRow}>
      {[...NAV_LINKS, ...(['moderator', 'admin'].includes(account?.role) ? [{to:'/moderation',label:'Moderation'}] : []), ...(account?.role === 'admin' ? [{to:'/administration',label:'Administration'}] : [])].map(({ to, label, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `${styles.navItem}${isActive ? ` ${styles.navActive}` : ''}`
          }
        >
          <span className={styles.navLabel}>{label}</span>
        </NavLink>
      ))}

      <Link to="/skill-points" className={styles.pointsFaq} aria-label="Your skill points">
        <img className={styles.sparkleIcon} src={Sparkle} alt="" />
        <span className={styles.pointsBalance}>{account ? Number(account.point_balance) : "—"} points</span>
      </Link>

      <div className={styles.headerActions}>
        <Link to="/notifications" className={styles.notificationButton} aria-label="Notifications">
          <img className={styles.bellIcon} src={Bell} alt="" />
        </Link>

        <Link to="/profile" className={styles.profileButton} aria-label="Your profile">
          <span className={styles.profileInitials}>{accountInitials(account)}</span>
        </Link>
      </div>
    </div>
  );
}