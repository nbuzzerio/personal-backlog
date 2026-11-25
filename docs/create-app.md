# App identity and development notes

Use the **[self-service deployment runbook](SELF_SERVICE_DEPLOYMENT.md)** for the
complete new-app or existing-app path. It owns the copy/configure/GitHub/deploy
sequence, commands and cleanup steps.

`config/app.ts` owns app ID, display name, base path, database identity and disabled
future sync declaration. For a new app, choose an unused slug and matching
`/apps/SLUG/` path; run `pnpm --silent app:config` to validate. Do not override Vite
base on the command line. Keep `sync.enabled: false`.

Replace the sample journal UI/model deliberately for a new domain, including
appropriate icons. For an existing app, preserve its authoritative screens,
storage model, database name/version and keys; integrate the deployment/PWA
contract without importing the sample database or changing real records.
Schema changes need explicit migrations and compatible backup formats, not
edits to a previously released migration.

Do not create two repositories with the same production slug unless replacement
of the same releases is intentional. Shared-account keys can deploy all validated
slugs; per-repository keys improve independent revocation, but do not by themselves
restrict a key to one slug. All apps on a shared origin/account must be trusted.
See the [runbook key tradeoff](SELF_SERVICE_DEPLOYMENT.md#13-copy-and-validate-the-complete-openssh-private-key-safely).
