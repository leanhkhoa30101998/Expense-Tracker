import type { Database } from '../../plugins/prisma.js';

export interface UserChanges {
  name?: string;
  avatarUrl?: string | null;
  timezone?: string;
}

// Every query is scoped by the userId taken from the authenticated session.
export function createMeRepo(db: Database) {
  return {
    findUser(userId: string) {
      return db.user.findUnique({ where: { id: userId } });
    },

    updateUser(userId: string, changes: UserChanges) {
      return db.user.update({ where: { id: userId }, data: changes });
    },

    listActiveSessions(userId: string, now: Date) {
      return db.session.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          client: true,
          userAgent: true,
          expiresAt: true,
          revokedAt: true,
          createdAt: true,
        },
      });
    },

    /** Returns false when the session does not exist for this user (other users' IDs → 404). */
    async revokeSession(userId: string, sessionId: string, now: Date) {
      const { count } = await db.session.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { revokedAt: now },
      });
      if (count === 1) return true;
      // Repeating the revoke of one's own session keeps the original revokedAt.
      return (await db.session.count({ where: { id: sessionId, userId } })) === 1;
    },
  };
}

export type MeRepo = ReturnType<typeof createMeRepo>;
