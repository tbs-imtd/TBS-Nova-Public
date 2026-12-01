import { z } from 'zod';

export const commandCenterSettingsSchema = z.object({ enabled: z.boolean() }).strict();
export type CommandCenterSettings = z.infer<typeof commandCenterSettingsSchema>;
