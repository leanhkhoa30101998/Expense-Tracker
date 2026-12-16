import { Prisma, type TxType, type User } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { Database } from '../../plugins/prisma.js';

export interface LoginIdentity {
  googleId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

export interface DefaultData {
  wallet: { name: string; icon: string };
  categories: readonly { type: TxType; name: string; icon: string; sortOrder: number }[];
}

export interface NewSession {
  refreshTokenHash: string;
  client: 'web' | 'native';
  userAgent: string | null;
  expiresAt: Date;
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export function createAuthRepo(db: Database) {
  async function loginOnce(identity: LoginIdentity, defaults: DefaultData, session: NewSession) {
    return db.$transaction(async (tx) => {
      // Existing users keep their profile (they may have edited it via PATCH /me).
      let user = await tx.user.findUnique({ where: { googleId: identity.googleId } });
      if (!user) {
        user = await tx.user.create({
          data: {
            ...identity,
            wallets: { create: { ...defaults.wallet, sortOrder: 0 } },
            categories: {
              createMany: {
                data: defaults.categories.map((category) => ({
                  ...category,
                  defaultKey: `${category.type}:${category.sortOrder}`,
                })),
              },
            },
          },
        });
      }
      const created = await tx.session.create({
        data: { ...session, userId: user.id },
        select: { id: true },
      });
      return { user, sessionId: created.id };
    });
  }

  return {
    /** Finds or creates (and seeds) the user and opens a session in one DB transaction. */
    async login(
      identity: LoginIdentity,
      defaults: DefaultData,
      session: NewSession,
    ): Promise<{ user: User; sessionId: string }> {
      try {
        return await loginOnce(identity, defaults, session);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
      // A concurrent first login created the same user; the retry finds it. A second unique
      // violation means the email belongs to another account.
      try {
        return await loginOnce(identity, defaults, session);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw new AppError('ACCOUNT_CONFLICT', 409, 'Email đã gắn với một tài khoản khác.');
      }
    },

    findActiveSession(sessionId: string, userId: string, now: Date) {
      return db.session.findFirst({
        where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: now } },
        select: { id: true },
      });
    },

    /**
     * Atomically swaps the refresh token hash with a single conditional UPDATE ... RETURNING.
     * Only one of several concurrent requests presenting the same token can match; the others
     * get null and the session stays valid. The user is loaded only after the write.
     */
    async rotateRefreshToken(oldHash: string, newHash: string, now: Date, expiresAt: Date) {
      const rows = await db.session.updateManyAndReturn({
        where: { refreshTokenHash: oldHash, revokedAt: null, expiresAt: { gt: now } },
        data: { refreshTokenHash: newHash, expiresAt },
        select: { id: true, userId: true },
      });
      const session = rows.length === 1 ? rows[0] : undefined;
      if (!session) return null;
      const user = await db.user.findUniqueOrThrow({ where: { id: session.userId } });
      return { ...session, user };
    },

    async revokeSession(sessionId: string, userId: string, now: Date) {
      await db.session.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { revokedAt: now },
      });
    },

    async revokeSessionByRefreshHash(refreshTokenHash: string, now: Date) {
      await db.session.updateMany({
        where: { refreshTokenHash, revokedAt: null },
        data: { revokedAt: now },
      });
    },
  };
}

export type AuthRepo = ReturnType<typeof createAuthRepo>;
