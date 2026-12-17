import { createRootRoute, createRoute, createRouter, Link, Outlet } from '@tanstack/react-router';
import { Foundation } from '@/components/layout/Foundation';
import { AppShell } from '@/components/layout/AppShell';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { LedgerBoundary } from '@/features/ledger/LedgerBoundary';
import { AcceptInvitation } from '@/routes/AcceptInvitation';
import { Login } from '@/routes/Login';
import { Categories } from '@/routes/Categories';
import { Wallets } from '@/routes/Wallets';
import { Settings } from '@/routes/Settings';
import { AuthGate } from '@/features/auth/AuthGate';
import { AuthSessionBoundary } from '@/features/auth/AuthSessionBoundary';
import { safeReturnTo } from '@/features/auth/return-to';
import { Journal } from '@/routes/Journal';
import { Reports } from '@/routes/Reports';
import { SearchTransactions } from '@/routes/SearchTransactions';
import { vi } from '@/lib/i18n/vi';

const rootRoute = createRootRoute({
  component: () => (
    <ThemeProvider>
      <AuthSessionBoundary>
        <Outlet />
      </AuthSessionBoundary>
    </ThemeProvider>
  ),
  notFoundComponent: () => (
    <section className="empty-page">
      <h1>{vi.notFound}</h1>
      <Link to="/">{vi.backHome}</Link>
    </section>
  ),
});
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_app',
  component: () => (
    <AuthGate>
      <LedgerBoundary>
        <AppShell />
      </LedgerBoundary>
    </AuthGate>
  ),
});
const publicRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_public',
  component: Foundation,
});
const indexRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: Journal });
const loginRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } =>
    search.returnTo === undefined ? {} : { returnTo: safeReturnTo(search.returnTo) },
  component: Login,
});
const acceptInvitationRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/invitations/accept',
  component: AcceptInvitation,
});
const walletsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/wallets',
  component: Wallets,
});
const reportsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/reports',
  component: Reports,
});
const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  component: Settings,
});
const categoriesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/categories',
  component: Categories,
});
const searchRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/search',
  component: SearchTransactions,
});
export const routeTree = rootRoute.addChildren([
  appRoute.addChildren([
    indexRoute,
    walletsRoute,
    reportsRoute,
    settingsRoute,
    categoriesRoute,
    searchRoute,
  ]),
  publicRoute.addChildren([loginRoute, acceptInvitationRoute]),
]);
export const router = createRouter({ routeTree, defaultPreload: 'intent' });
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
