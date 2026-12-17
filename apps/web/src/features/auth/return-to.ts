const protectedPaths = [
  '/',
  '/wallets',
  '/reports',
  '/settings',
  '/categories',
  '/search',
] as const;
export function safeReturnTo(value: unknown): (typeof protectedPaths)[number] {
  return protectedPaths.find((path) => path === value) ?? '/';
}
