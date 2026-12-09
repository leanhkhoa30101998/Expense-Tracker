const allowed = new Set(['/', '/wallets', '/reports', '/settings', '/categories']);
export function safeReturnTo(value: unknown): '/' | '/wallets' | '/reports' | '/settings' {
  // Phase 3 has no protected search parameters; don't carry untrusted URLs into navigation.
  return typeof value === 'string' && allowed.has(value)
    ? (value as '/' | '/wallets' | '/reports' | '/settings')
    : '/';
}
