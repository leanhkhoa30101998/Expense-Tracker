import { BrandMark } from '@/components/BrandMark';
import { Link } from '@tanstack/react-router';
import { Settings, UserRound } from 'lucide-react';
import { navigation } from './navigation';
import { vi } from '@/lib/i18n/vi';
import { useMe } from '@/features/auth/api';
import { profileInitials } from '@/features/auth/profile';

export function Sidebar() {
  const { data: user } = useMe();
  return (
    <aside className="sidebar">
      <Link to="/" className="brand">
        <span className="brand-symbol" aria-hidden="true">
          <BrandMark />
        </span>
        <span>
          {vi.appName}
          <small>{vi.personalFinance}</small>
        </span>
      </Link>
      <p className="sidebar-section">{vi.mySpace}</p>
      <nav aria-label={vi.mainNavigation}>
        {navigation.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            activeOptions={{ exact: true }}
            activeProps={{ 'aria-current': 'page', className: 'is-active' }}
          >
            <item.icon aria-hidden="true" size={21} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <Link to="/settings" className="settings-link">
          <Settings aria-hidden="true" size={20} />
          {vi.settings}
        </Link>
        <div className="profile-caption">
          <span className="profile-avatar">
            {user ? profileInitials(user.name) : <UserRound aria-hidden="true" size={20} />}
          </span>
          <div>
            {user?.name ?? vi.personalNotebook}
            <small>{vi.privateNotebook}</small>
          </div>
        </div>
      </div>
    </aside>
  );
}
