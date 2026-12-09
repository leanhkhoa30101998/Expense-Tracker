import { useRef, useState, type MouseEvent } from 'react';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { Plus, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';
import { BottomNav } from './BottomNav';
import { NavRail } from './NavRail';
import { Sidebar } from './Sidebar';
import { ThemeToggle } from './ThemeProvider';
import { ResponsiveSheet } from './ResponsiveSheet';

export function AppShell() {
  const [open, setOpen] = useState(false);
  const returnFocusRef = useRef<HTMLButtonElement>(null);
  const openSheet = (event: MouseEvent<HTMLButtonElement>) => {
    returnFocusRef.current = event.currentTarget;
    setOpen(true);
  };
  const path = useRouterState({ select: (state) => state.location.pathname });
  const title =
    path === '/wallets'
      ? vi.wallets
      : path === '/reports'
        ? vi.reports
        : path === '/settings'
          ? vi.settings
          : vi.home;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {vi.skipContent}
      </a>
      <Sidebar />
      <NavRail />
      <div className="shell-body">
        <header className="shell-header">
          <div>
            <p>{vi.mySpace}</p>
            <h1>{title}</h1>
          </div>
          <div className="header-actions">
            <ThemeToggle />
            <Link to="/settings" className="mobile-settings" aria-label={vi.settings}>
              <Settings aria-hidden="true" size={21} />
            </Link>
            <Button className="desktop-add" onClick={openSheet}>
              <Plus aria-hidden="true" />
              {vi.addEntry}
            </Button>
          </div>
        </header>
        <main id="main-content" className="shell-main">
          <Outlet />
        </main>
        <footer className="shell-footer">{vi.tagline}</footer>
      </div>
      <BottomNav />
      <Button className="floating-add" aria-label={vi.addEntry} onClick={openSheet}>
        <Plus aria-hidden="true" size={25} />
      </Button>
      <ResponsiveSheet
        open={open}
        onOpenChange={setOpen}
        returnFocusRef={returnFocusRef}
        title={vi.addEntry}
        description={vi.addEntryDescription}
      >
        <div className="sheet-placeholder">
          <p>{vi.entryPreparing}</p>
          <Button onClick={() => setOpen(false)}>{vi.understood}</Button>
        </div>
      </ResponsiveSheet>
    </div>
  );
}
