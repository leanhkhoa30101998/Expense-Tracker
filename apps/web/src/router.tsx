import { createRootRoute, createRoute, createRouter, Link, Outlet } from '@tanstack/react-router';
import { Foundation } from '@/components/layout/Foundation';
import { AppShell } from '@/components/layout/AppShell';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { Welcome } from '@/routes/Welcome';
import { Journal } from '@/routes/Journal';
import { Placeholder } from '@/routes/Placeholder';
import { vi } from '@/lib/i18n/vi';

const rootRoute = createRootRoute({
  component: () => (
    <ThemeProvider>
      <Outlet />
    </ThemeProvider>
  ),
  notFoundComponent: () => (
    <section className="empty-page">
      <h1>{vi.notFound}</h1>
      <Link to="/">{vi.backHome}</Link>
    </section>
  ),
});
const appRoute = createRoute({ getParentRoute: () => rootRoute, id: '_app', component: AppShell });
const publicRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_public',
  component: Foundation,
});
const indexRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: Journal });
const loginRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/login',
  component: Welcome,
});
const walletsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/wallets',
  component: () => <Placeholder title={vi.emptyWallets} description={vi.emptyWalletsDescription} />,
});
const reportsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/reports',
  component: () => <Placeholder title={vi.emptyReports} description={vi.emptyReportsDescription} />,
});
const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  component: () => <Placeholder title={vi.settings} description={vi.settingsDescription} />,
});
export const routeTree = rootRoute.addChildren([
  appRoute.addChildren([indexRoute, walletsRoute, reportsRoute, settingsRoute]),
  publicRoute.addChildren([loginRoute]),
]);
export const router = createRouter({ routeTree, defaultPreload: 'intent' });
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
