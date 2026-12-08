import { z } from 'zod';

import { clientTypeSchema, idSchema, nameSchema, timestampSchema } from './common.js';

export const timezoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('vi-VN', { timeZone });
      return true;
    } catch {
      return false;
    }
  }, 'Múi giờ không hợp lệ.');

export const googleLoginSchema = z.strictObject({ idToken: z.string().min(1).max(16384) });
export const refreshSchema = z.strictObject({
  refreshToken: z.string().min(1).max(1024).optional(),
});
export const nativeTokensSchema = z.strictObject({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});
// Only served when NODE_ENV is development/test; lets tests and E2E create distinct fake users.
export const devLoginSchema = z.strictObject({
  email: z.email().max(254).optional(),
  name: nameSchema.optional(),
});
export const userSchema = z.strictObject({
  id: idSchema,
  email: z.email(),
  name: nameSchema,
  avatarUrl: z.httpUrl().nullable(),
  timezone: timezoneSchema,
  createdAt: timestampSchema,
});
export const updateMeSchema = z
  .strictObject({
    name: nameSchema.optional(),
    avatarUrl: z.httpUrl().nullable().optional(),
    timezone: timezoneSchema.optional(),
  })
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    'Cần ít nhất một thay đổi.',
  );
export const sessionSchema = z.strictObject({
  id: idSchema,
  client: clientTypeSchema,
  userAgent: z.string().nullable(),
  expiresAt: timestampSchema,
  revokedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  isCurrent: z.boolean(),
});

// Web receives cookies and `{ user }`; native (`X-Client: native`) also receives the tokens in JSON.
export const webAuthResponseSchema = z.strictObject({ user: userSchema });
export const nativeAuthResponseSchema = webAuthResponseSchema.extend(nativeTokensSchema.shape);
export const authResponseSchema = z.union([nativeAuthResponseSchema, webAuthResponseSchema]);
export const sessionsResponseSchema = z.strictObject({ sessions: z.array(sessionSchema) });

export type User = z.output<typeof userSchema>;
export type GoogleLoginInput = z.output<typeof googleLoginSchema>;
export type UpdateMeInput = z.output<typeof updateMeSchema>;
export type DevLoginInput = z.output<typeof devLoginSchema>;
export type Session = z.output<typeof sessionSchema>;
export type AuthResponse = z.output<typeof authResponseSchema>;
