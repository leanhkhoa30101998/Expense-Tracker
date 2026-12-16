export interface GoogleSignInOptions {
  container: HTMLElement;
  clientId: string;
  signal: AbortSignal;
  onReady?: () => void;
  onClick?: () => void;
}
export interface AuthCoordinator {
  runExclusive<T>(action: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  subscribe(listener: () => void): () => void;
}
export interface Platform {
  readonly isNative: boolean;
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  createIdempotencyKey: () => string;
  today: (timezone?: string) => string;
  themePreference: {
    get(): 'light' | 'dark';
    set(value: 'light' | 'dark'): void;
  };
  authStorage: {
    getRefreshToken(): Promise<string | null>;
    setRefreshToken(token: string): Promise<void>;
    clear(): Promise<void>;
  };
  authCoordinator: AuthCoordinator;
  googleSignIn(options: GoogleSignInOptions): Promise<string>;
  invitationLink(token: string): string;
  invitationToken(): string;
  copyText(text: string): Promise<void>;
  saveFile(name: string, blob: Blob): Promise<void>;
  haptics: { tap(): Promise<void> };
}
export class PlatformError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'PlatformError';
  }
}
