import { BrandMark } from '@/components/BrandMark';
import { Link } from '@tanstack/react-router';
import { Settings } from 'lucide-react';
import { navigation } from './navigation';
import { vi } from '@/lib/i18n/vi';

export function NavRail() {
  return (
    <aside className="nav-rail">
      <Link to="/" className="rail-brand" aria-label={vi.appName}>
        <BrandMark />
      </Link>
      <nav aria-label={vi.mainNavigation}>
        {navigation.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            activeOptions={{ exact: true }}
            activeProps={{ 'aria-current': 'page', className: 'is-active' }}
          >
            <item.icon aria-hidden="true" size={23} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
      <Link to="/settings" className="rail-settings" aria-label={vi.settings}>
        <Settings aria-hidden="true" />
      </Link>
    </aside>
  );
}
