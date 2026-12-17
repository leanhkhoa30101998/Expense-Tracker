import { useCallback, useRef, useState, type MouseEvent } from 'react';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import { Plus, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { searchVi, vi } from '@/lib/i18n/vi';
import { BottomNav } from './BottomNav';
import { NavRail } from './NavRail';
import { Sidebar } from './Sidebar';
import { ThemeToggle } from './ThemeProvider';
import { ResponsiveSheet } from './ResponsiveSheet';
import { TransactionFormSession, TransactionFormContent } from '@/components/TransactionForm';
import { useNewEntryShortcut } from '@/platform/keyboard';

export function AppShell() {
  const [open, setOpen] = useState(false);
  const returnFocusRef = useRef<HTMLButtonElement>(null);
  const generation = useRef(0);
  const opened = useRef(false);
  const desktopAdd = useRef<HTMLButtonElement>(null);
  const [instance, setInstance] = useState(0);
  const changeOpen = (value: boolean) => {
    if (opened.current === value) return;
    opened.current = value;
    if (value) {
      generation.current++;
      setInstance(generation.current);
    } else generation.current++;
    setOpen(value);
  };
  const shortcut = useCallback(() => {
    if (opened.current) return;
    opened.current = true;
    generation.current++;
    setInstance(generation.current);
    returnFocusRef.current = desktopAdd.current;
    setOpen(true);
  }, []);
  useNewEntryShortcut(shortcut);
  const openSheet = (event: MouseEvent<HTMLButtonElement>) => {
    returnFocusRef.current = event.currentTarget;
    changeOpen(true);
  };
  const path = useRouterState({ select: (state) => state.location.pathname });
  const title =
    path === '/categories'
      ? vi.manageCategories
      : path === '/wallets'
        ? vi.wallets
        : path === '/reports'
          ? vi.reports
          : path === '/settings'
            ? vi.settings
            : path === '/search'
              ? searchVi.title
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
            <Button ref={desktopAdd} className="desktop-add" onClick={openSheet}>
              <Plus aria-hidden="true" />
              {vi.addEntry}
            </Button>
          </div>
        </header>
        <main id="main-content" className="shell-main" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="shell-footer">{vi.tagline}</footer>
      </div>
      <BottomNav />
      <Button className="floating-add" aria-label={vi.addEntry} onClick={openSheet}>
        <Plus aria-hidden="true" size={25} />
      </Button>
      <TransactionFormSession
        key={instance}
        enabled={open}
        onSaved={() => {
          if (generation.current === instance) changeOpen(false);
        }}
      >
        <ResponsiveSheet
          open={open}
          onOpenChange={changeOpen}
          followKeyboard
          returnFocusRef={returnFocusRef}
          title={vi.addEntry}
          description={vi.addEntryDescription}
        >
          <TransactionFormContent />
        </ResponsiveSheet>
      </TransactionFormSession>
    </div>
  );
}
