import { BrandMark } from '@/components/BrandMark';
import { Link, Outlet } from '@tanstack/react-router';
import { ThemeToggle } from './ThemeProvider';
import { vi } from '@/lib/i18n/vi';

export function Foundation() {
  return (
    <>
      <a className="skip-link" href="#main-content">
        {vi.skipContent}
      </a>
      <div className="foundation">
        <header className="site-header">
          <Link to="/" className="brand">
            <span className="brand-symbol" aria-hidden="true">
              <BrandMark />
            </span>
            <span>
              {vi.appName}
              <small>{vi.personalFinance}</small>
            </span>
          </Link>
          <div className="header-actions">
            <ThemeToggle />
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="site-footer">
          <span>{vi.appName}</span>
          <p>{vi.tagline}</p>
        </footer>
      </div>
    </>
  );
}
