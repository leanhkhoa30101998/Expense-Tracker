import { useState } from 'react';
import { Link, Outlet } from '@tanstack/react-router';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';

export function Foundation() {
  const [dark, setDark] = useState(false);
  return (
    <div className={dark ? 'app-theme dark' : 'app-theme'}>
      <a className="skip-link" href="#main-content">
        {vi.skipContent}
      </a>
      <div className="foundation">
        <header className="site-header">
          <Link to="/" className="brand">
            <span className="brand-symbol" aria-hidden="true">
              s.
            </span>
            <span>
              {vi.appName}
              <small>{vi.personalFinance}</small>
            </span>
          </Link>
          <div className="header-actions">
            <Button
              variant="ghost"
              size="icon"
              aria-label={dark ? vi.lightTheme : vi.darkTheme}
              onClick={() => setDark((value) => !value)}
            >
              {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            </Button>
            <Button variant="outline" asChild>
              <Link to="/login">{vi.login}</Link>
            </Button>
          </div>
        </header>
        <main id="main-content">
          <Outlet />
        </main>
        <footer className="site-footer">
          <span>{vi.appName}</span>
          <p>{vi.tagline}</p>
        </footer>
      </div>
    </div>
  );
}
