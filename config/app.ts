import { z } from 'zod';

export const slugPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const appConfigSchema = z
  .object({
    id: z.string().max(48).regex(slugPattern),
    displayName: z.string().trim().min(1).max(80),
    basePath: z.string(),
    databaseName: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/),
    sync: z
      .object({ enabled: z.literal(false), endpoint: z.url().optional() })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.basePath !== `/apps/${value.id}/`) {
      context.addIssue({
        code: 'custom',
        path: ['basePath'],
        message: 'Expected /apps/{id}/ with a trailing slash',
      });
    }
  });

// The app ID also namespaces backup documents and the service worker cache.
export const appConfig = appConfigSchema.parse({
  id: 'backlog',
  displayName: 'Backlog',
  basePath: '/apps/backlog/',
  databaseName: 'personal-backlog',
  sync: { enabled: false },
});

export function isHouseholdSyncEnabled(hostname: string) {
  return (
    Boolean(appConfig.sync?.enabled) ||
    ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)
  );
}
