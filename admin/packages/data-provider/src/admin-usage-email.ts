import { z } from 'zod';
import { adminEmailContentSchema } from './admin-email';

const PLACEHOLDER_PATTERN = /\{\{([^{}]*)\}\}/g;
const PLACEHOLDERS = ['usagePercent', 'thresholdPercent', 'month'];
const templateSchema = adminEmailContentSchema
  .extend({
    subject: adminEmailContentSchema.shape.subject.pipe(z.string().max(90)),
    body: adminEmailContentSchema.shape.body.pipe(z.string().max(9000)),
  })
  .superRefine((content, context) => {
    for (const field of ['subject', 'body'] as const) {
      if (
        Array.from(content[field].matchAll(PLACEHOLDER_PATTERN)).some(
          (match) => !PLACEHOLDERS.includes(match[1]),
        )
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: 'Unsupported placeholder',
        });
      }
    }
  });

export const adminUsageEmailSettingsSchema = z
  .object({
    enabled: z.boolean(),
    autoResetEnabled: z.boolean().default(false),
    thresholdPercent: z.number().int().min(1).max(100),
    content: z.object({ en: templateSchema, fr: templateSchema }).strict(),
  })
  .strict()
  .refine(({ content }) => content.en.body.length + content.fr.body.length <= 18_000);

export const adminUsageEmailUpdateSchema = z
  .object({ settings: adminUsageEmailSettingsSchema })
  .strict();

export const adminUsageEmailResponseSchema = z.object({
  settings: adminUsageEmailSettingsSchema,
  activity: z.object({
    month: z.string(),
    sent: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    unconfirmed: z.number().int().nonnegative(),
    suppressed: z.number().int().nonnegative().default(0),
    lastSentAt: z.string().datetime().nullable(),
  }),
});

export type AdminUsageEmailSettings = z.infer<typeof adminUsageEmailSettingsSchema>;
export type AdminUsageEmailResponse = z.infer<typeof adminUsageEmailResponseSchema>;

export const DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS: AdminUsageEmailSettings = {
  enabled: false,
  autoResetEnabled: false,
  thresholdPercent: 80,
  content: {
    en: {
      subject: 'Your Nova usage is at {{usagePercent}}%',
      body: 'You have used **{{usagePercent}}%** of your Nova credit limit for the current usage period.\n\nYou can review your usage and available options in Nova. Your monthly allowance renews at the start of the next month.',
    },
    fr: {
      subject: 'Votre utilisation de Nova atteint {{usagePercent}} %',
      body: 'Vous avez utilisé **{{usagePercent}} %** de votre limite de crédits Nova pour la période d’utilisation en cours.\n\nVous pouvez consulter votre utilisation et les options disponibles dans Nova. Votre allocation mensuelle est renouvelée au début du mois suivant.',
    },
  },
};

/** Only numeric usage data and the UTC month are interpolated; no user-authored values. */
export function renderAdminUsageEmailContent(
  settings: AdminUsageEmailSettings,
  usagePercent = settings.thresholdPercent,
  month = new Date().toISOString().slice(0, 7),
): { subject: string; body: string } {
  const values: { [key: string]: string | undefined } = {
    usagePercent: String(Math.floor(usagePercent)),
    thresholdPercent: String(settings.thresholdPercent),
    month,
  };
  const render = (text: string) =>
    text.replace(PLACEHOLDER_PATTERN, (match, key: string) => values[key] ?? match);
  return {
    subject: `${render(settings.content.en.subject)} / ${render(settings.content.fr.subject)}`,
    body: `${render(settings.content.en.body)}\n\n---\n\n${render(settings.content.fr.body)}`,
  };
}
