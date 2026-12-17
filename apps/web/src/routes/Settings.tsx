import { Link } from '@tanstack/react-router';
import { Tags, ArrowRight, LogOut, UserRound } from 'lucide-react';
import { useMe, useLogout } from '@/features/auth/api';
import { profileInitials } from '@/features/auth/profile';
import { ThemeToggle } from '@/components/layout/ThemeProvider';
import { LedgerSettings } from '@/features/ledger/LedgerSettings';
import { ExportTransactions } from '@/features/export/ExportTransactions';
import { PwaSettings } from '@/components/PwaStatus';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';

export function Settings() {
  const { data: user } = useMe();
  const logout = useLogout();
  return (
    <div className="settings-page">
      <section className="settings-card">
        <div className="settings-profile">
          <span className="settings-avatar">
            {user ? profileInitials(user.name) : <UserRound aria-hidden="true" />}
          </span>
          <div>
            <h2>{user?.name ?? vi.personalNotebook}</h2>
            <p>{user?.email}</p>
          </div>
        </div>
      </section>
      <Link to="/categories" className="settings-card settings-categories">
        <Tags aria-hidden="true" size={22} />
        <span>
          <strong>{vi.manageCategories}</strong>
          <span>{vi.manageCategoriesDescription}</span>
        </span>
        <ArrowRight aria-hidden="true" size={19} />
      </Link>
      <section className="settings-card settings-theme">
        <div>
          <h2>{vi.appearance}</h2>
          <p>{vi.settingsDescription}</p>
        </div>
        <ThemeToggle />
      </section>
      <LedgerSettings />
      <ExportTransactions />
      <PwaSettings />
      <section className="settings-card">
        <h2>{vi.session}</h2>
        <p>{vi.logoutDescription}</p>
        <Button
          variant="outline"
          className="logout-button"
          disabled={logout.isPending}
          onClick={() => logout.mutate()}
        >
          <LogOut aria-hidden="true" size={18} />
          {logout.isPending ? vi.signingOut : vi.logout}
        </Button>
        {logout.isError && (
          <p className="settings-error" role="alert">
            {vi.logoutFailed}
          </p>
        )}
      </section>
    </div>
  );
}
