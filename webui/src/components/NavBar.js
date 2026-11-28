import { Link, NavLink } from 'react-router-dom';
import styles from '../styles/navbar.module.css';
import { useAccountSummary } from '../hooks/AccountSummary';
import { getUserInitials, useCurrentUser } from '../user/CurrentUser';
import Bell from '../styles/icons/Notification.svg';
import Sparkle from '../styles/icons/NavBar-Sparkle.svg';

const NAV_LINKS = [
  { to: '/homepage', label: 'Home', end: true },
  { to: '/explore', label: 'Explore' },
  { to: '/sessions', label: 'Sessions' },
  { to: '/teach', label: 'Teach a skill' },
  { to: '/community', label: 'Community' },
];

export default function NavBar() {
  const { account } = useAccountSummary();
  const currentUser = useCurrentUser();
  const name = currentUser?.name || account?.name;
  const role = currentUser?.role || account?.role;
  const points = account ? Number(account.point_balance) : currentUser?.points;
  const links = [...NAV_LINKS];
  if (['moderator', 'admin'].includes(role)) links.push({to:'/moderation',label:'Moderation'});
  if (role === 'admin') links.push({to:'/administration',label:'Administration'});

  return <div className={styles.headerRow}>
    <Link to="/homepage" className={styles.brand} aria-label="SkillTrade home">
      <span className={styles.skillText}>skill</span><span className={styles.tradeText}>Trade</span>
    </Link>
    <nav className={styles.navLinks} aria-label="Primary navigation">
      {links.map(({to,label,end}) => <NavLink key={to} to={to} end={end}
        className={({isActive}) => `${styles.navItem}${isActive ? ` ${styles.navActive}` : ''}`}>
        <span className={styles.navLabel}>{label}</span>
      </NavLink>)}
    </nav>
    <Link to="/skill-points" className={styles.pointsFaq} aria-label="Your skill points">
      <img className={styles.sparkleIcon} src={Sparkle} alt=""/>
      <span className={styles.pointsBalance}>{points ?? '—'} points</span>
    </Link>
    <div className={styles.headerActions}>
      <Link to="/notifications" className={styles.notificationButton} aria-label="Notifications"><img className={styles.bellIcon} src={Bell} alt=""/></Link>
      <Link to="/profile" className={styles.profileButton} aria-label="Your profile"><span className={styles.profileInitials}>{name ? getUserInitials(name) : ''}</span></Link>
    </div>
  </div>;
}
