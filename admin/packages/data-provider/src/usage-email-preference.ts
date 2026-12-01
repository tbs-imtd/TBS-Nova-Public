import { z } from 'zod';

export const usageEmailPreferenceSchema = z.object({ enabled: z.boolean() }).strict();
export const usageEmailUnsubscribeSchema = z
  .object({ token: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export type UsageEmailPreference = z.infer<typeof usageEmailPreferenceSchema>;
