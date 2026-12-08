import type { Session, UpdateMeInput, User } from '@expense-tracker/shared';

import type { User as UserRow } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import type { MeRepo, UserChanges } from './me.repo.js';

function notFound() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy tài nguyên.');
}

/** Public user DTO: never exposes Google/Apple IDs. */
export function toUserDto(user: UserRow): User {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    timezone: user.timezone,
    createdAt: user.createdAt.toISOString(),
  };
}

export function createMeService(repo: MeRepo) {
  return {
    async getMe(userId: string) {
      const user = await repo.findUser(userId);
      if (!user) throw notFound();
      return toUserDto(user);
    },

    async updateMe(userId: string, input: UpdateMeInput) {
      const changes: UserChanges = {};
      if (input.name !== undefined) changes.name = input.name;
      if (input.avatarUrl !== undefined) changes.avatarUrl = input.avatarUrl;
      if (input.timezone !== undefined) changes.timezone = input.timezone;
      return toUserDto(await repo.updateUser(userId, changes));
    },

    async listSessions(userId: string, currentSessionId: string): Promise<Session[]> {
      const sessions = await repo.listActiveSessions(userId, new Date());
      return sessions.map((session) => ({
        id: session.id,
        client: session.client === 'native' ? 'native' : 'web',
        userAgent: session.userAgent,
        expiresAt: session.expiresAt.toISOString(),
        revokedAt: session.revokedAt?.toISOString() ?? null,
        createdAt: session.createdAt.toISOString(),
        isCurrent: session.id === currentSessionId,
      }));
    },

    async revokeSession(userId: string, sessionId: string) {
      if (!(await repo.revokeSession(userId, sessionId, new Date()))) throw notFound();
    },
  };
}

export type MeService = ReturnType<typeof createMeService>;
