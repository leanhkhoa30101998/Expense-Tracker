import { createRootRoute, createRoute, createRouter, Link } from '@tanstack/react-router';
import { Foundation } from '@/components/layout/Foundation';
import { Welcome } from '@/routes/Welcome';
import { Placeholder } from '@/routes/Placeholder';
import { vi } from '@/lib/i18n/vi';

const rootRoute = createRootRoute({
  component: Foundation,
  notFoundComponent: () => (
    <section className="empty-page">
      <h1>{vi.notFound}</h1>
      <Link to="/">{vi.backHome}</Link>
    </section>
  ),
});
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Welcome });
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: () => <Placeholder title={vi.loginHeading} description={vi.loginDescription} />,
});
const walletsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/wallets',
  component: () => <Placeholder title={vi.emptyWallets} description={vi.emptyWalletsDescription} />,
});
const reportsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reports',
  component: () => <Placeholder title={vi.emptyReports} description={vi.emptyReportsDescription} />,
});
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: () => <Placeholder title={vi.settings} description={vi.settingsDescription} />,
});
export const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  walletsRoute,
  reportsRoute,
  settingsRoute,
]);
export const router = createRouter({ routeTree, defaultPreload: 'intent' });
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
