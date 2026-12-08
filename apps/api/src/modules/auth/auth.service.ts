import { userSchema, type DevLoginInput, type User } from '@expense-tracker/shared';

import { AppError } from '../../lib/errors.js';
import type { GoogleIdentity, GoogleVerifier } from '../../lib/google-verify.js';
import {
  generateRefreshToken,
  hashRefreshToken,
  REFRESH_TOKEN_TTL_MS,
  type AccessTokens,
} from '../../lib/tokens.js';
import { toUserDto } from '../me/me.service.js';
import type { AuthRepo, DefaultData, LoginIdentity } from './auth.repo.js';

export type ClientType = 'web' | 'native';

export interface IssuedSession {
  user: User;
  accessToken: string;
  refreshToken: string;
}

// PROJECT.md F5/F6: seeded on the first login. Icons are lucide-react names.
const EXPENSE_CATEGORIES = [
  ['Ăn uống', 'utensils'],
  ['Đi lại', 'car'],
  ['Mua sắm', 'shopping-bag'],
  ['Bia', 'beer'],
  ['Cà phê', 'coffee'],
  ['Cân đối', 'scale'],
  ['Điện-Gas-Internet', 'plug-zap'],
  ['Giải trí', 'gamepad-2'],
  ['Nhà cửa', 'house'],
  ['Du lịch', 'plane'],
  ['Sức khoẻ', 'heart-pulse'],
  ['Thể thao', 'dumbbell'],
  ['Sự kiện', 'party-popper'],
  ['Spa', 'sparkles'],
  ['Đầu tư', 'trending-up'],
  ['Khác', 'ellipsis'],
] as const;
const INCOME_CATEGORIES = [
  ['Lương', 'banknote'],
  ['Thưởng', 'gift'],
  ['Phụ cấp', 'hand-coins'],
  ['Lãi đầu tư', 'piggy-bank'],
  ['Thu khác', 'circle-plus'],
] as const;

export const DEFAULT_DATA: DefaultData = {
  wallet: { name: 'Chi tiêu', icon: 'wallet' },
  categories: [
    ...EXPENSE_CATEGORIES.map(([name, icon], sortOrder) => ({
      type: 'EXPENSE' as const,
      name,
      icon,
      sortOrder,
    })),
    ...INCOME_CATEGORIES.map(([name, icon], sortOrder) => ({
      type: 'INCOME' as const,
      name,
      icon,
      sortOrder,
    })),
  ],
};

const NAME_MAX_LENGTH = 100;
const USER_AGENT_MAX_LENGTH = 512;

/** Collapses whitespace, strips control characters and cuts at 100 UTF-16 units without
 * splitting a surrogate pair, matching the shared `nameSchema` limits. */
function cleanName(value: string): string {
  const collapsed = value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let result = '';
  for (const char of collapsed) {
    if (result.length + char.length > NAME_MAX_LENGTH) break;
    result += char;
  }
  return result.trim();
}

export function normalizeDisplayName(name: string | null, email: string): string {
  return cleanName(name ?? '') || cleanName(email.split('@')[0] ?? '') || 'Người dùng';
}

function invalidGoogleToken() {
  return new AppError('INVALID_GOOGLE_TOKEN', 401, 'Đăng nhập Google không hợp lệ.');
}

function unauthorized() {
  return new AppError('UNAUTHORIZED', 401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
}

function toLoginIdentity(identity: GoogleIdentity): LoginIdentity {
  if (!userSchema.shape.email.safeParse(identity.email).success) throw invalidGoogleToken();
  const avatar = identity.picture;
  const avatarUrl =
    avatar !== null && avatar.length <= 2048 && userSchema.shape.avatarUrl.safeParse(avatar).success
      ? avatar
      : null;
  return {
    googleId: identity.googleId,
    email: identity.email,
    name: normalizeDisplayName(identity.name, identity.email),
    avatarUrl,
  };
}

function truncateUserAgent(userAgent: string | undefined): string | null {
  return userAgent ? userAgent.slice(0, USER_AGENT_MAX_LENGTH) : null;
}

export function createAuthService(deps: {
  repo: AuthRepo;
  verifier: GoogleVerifier;
  tokens: AccessTokens;
}) {
  const { repo, verifier, tokens } = deps;

  async function startSession(
    identity: GoogleIdentity,
    client: ClientType,
    userAgent: string | undefined,
  ): Promise<IssuedSession> {
    const refreshToken = generateRefreshToken();
    const { user, sessionId } = await repo.login(toLoginIdentity(identity), DEFAULT_DATA, {
      refreshTokenHash: hashRefreshToken(refreshToken),
      client,
      userAgent: truncateUserAgent(userAgent),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    });
    const accessToken = await tokens.sign({ userId: user.id, sessionId });
    return { user: toUserDto(user), accessToken, refreshToken };
  }

  return {
    async loginWithGoogle(idToken: string, client: ClientType, userAgent: string | undefined) {
      return startSession(await verifier.verify(idToken), client, userAgent);
    },

    /** Development/test only; the route is not registered in production. */
    async devLogin(input: DevLoginInput, client: ClientType, userAgent: string | undefined) {
      const email = input.email ?? 'dev@example.test';
      return startSession(
        { googleId: `dev:${email}`, email, name: input.name ?? 'Dev User', picture: null },
        client,
        userAgent,
      );
    },

    async refresh(refreshToken: string): Promise<IssuedSession> {
      const now = new Date();
      const nextToken = generateRefreshToken();
      const rotated = await repo.rotateRefreshToken(
        hashRefreshToken(refreshToken),
        hashRefreshToken(nextToken),
        now,
        new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
      );
      // Old, unknown, revoked, expired, or lost-the-race tokens: reject without revoking.
      if (!rotated) throw unauthorized();
      const accessToken = await tokens.sign({ userId: rotated.userId, sessionId: rotated.id });
      return { user: toUserDto(rotated.user), accessToken, refreshToken: nextToken };
    },

    /** Revokes the session identified by a (signature-valid) access token or a refresh token. */
    async logout(credentials: { accessToken: string | null; refreshToken: string | null }) {
      const now = new Date();
      const claims = credentials.accessToken ? await tokens.verify(credentials.accessToken) : null;
      if (claims) {
        await repo.revokeSession(claims.sessionId, claims.userId, now);
      } else if (credentials.refreshToken) {
        await repo.revokeSessionByRefreshHash(hashRefreshToken(credentials.refreshToken), now);
      }
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
