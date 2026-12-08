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

export type User = z.output<typeof userSchema>;
export type GoogleLoginInput = z.output<typeof googleLoginSchema>;
export type UpdateMeInput = z.output<typeof updateMeSchema>;
