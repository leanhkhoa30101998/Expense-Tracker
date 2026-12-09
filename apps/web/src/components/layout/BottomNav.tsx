import { Link } from '@tanstack/react-router';
import { navigation } from './navigation';
import { vi } from '@/lib/i18n/vi';

export function BottomNav() {
  return (
    <nav className="bottom-nav" aria-label={vi.mainNavigation}>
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
  );
}
