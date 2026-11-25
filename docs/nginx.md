# Nginx routing reference

The **[self-service runbook](SELF_SERVICE_DEPLOYMENT.md)** is the owner entry
point. The actual reusable snippet is
[`infra/nginx/personal-apps.conf`](../infra/nginx/personal-apps.conf), included
inside the existing HTTPS server before regexes that might otherwise match apps.
The established Droplet already has the working generic redirect; adding another
app requires no Nginx change or bootstrap rerun.

| Request                                                 | Required behavior                    |
| ------------------------------------------------------- | ------------------------------------ |
| `/apps/SLUG` for a published valid app                  | 308 to the same-origin `/apps/SLUG/` |
| `/apps/SLUG/`                                           | Published index, 200                 |
| `/apps/SLUG/settings` or valid extensionless deep link  | SPA index, 200                       |
| Missing asset / final path component with extension     | 404, never fallback HTML             |
| Unknown app, invalid slug, dotfile, `/apps` or `/apps/` | 404                                  |
| Existing website routes outside the app prefix          | Existing server behavior retained    |

The slashless redirect precedes the application regex, checks for that app's
published `index.html`, and retains the same 48-character slug limit. Its target
is built only from the validated slug, not a query-string destination. Nginx may
emit an absolute same-origin Location or a relative path. Both are valid; tests
must inspect the initial 308 without following it invisibly to 200.
See Nginx's [return directive](https://nginx.org/en/docs/http/ngx_http_rewrite_module.html#return)
and [absolute_redirect behavior](https://nginx.org/en/docs/http/ngx_http_core_module.html#absolute_redirect).

The existing application regex, symlink-root layout, dotfile guard, unknown-app
guard, missing-static-file rejection and named SPA fallback remain in place.
Nginx normalizes URI escapes/dot segments before location selection; never rely
on a browser's rendered address alone to evaluate a raw-path test. Do not enable
`disable_symlinks on`: release activation uses symlinks. Dotted SPA route names
such as `/reports/2026.11` are reserved as static-file paths and return 404 if absent.

Static and fallback locations set their own no-cache/nosniff headers and explicitly
include the reviewed host policy from
`/etc/nginx/snippets/personal-apps-security-headers.conf`. The new redirect sets no
headers of its own, preserving the existing parent header inheritance behavior.
See [security headers](security-headers.md). Do not replace the existing server,
TLS policy, unrelated locations or its security include.

## Isolated regression test

After `pnpm build`, on Linux with Docker:

```sh
python3 infra/tests/nginx_integration.py
```

Or with an existing local Nginx binary and no system configuration changes:

```sh
python3 infra/tests/nginx_integration.py --nginx /ABSOLUTE/PATH/TO/nginx
```

The harness activates the real built artifact in a temporary directory, uses the
actual snippet, binds loopback, and tests exact redirect destinations, query
confinement, valid roots/deep links, invalid/overlong/unknown apps, static assets,
security/cache headers, existing website routes and symlink publication. It never
contacts the Droplet. A missing Docker/Nginx runtime means this check is unavailable,
not passed. Hosted CI runs the Docker path before publishing the deploy artifact.
The Docker fixture selects relative redirects to avoid exposing its internal
port 80 instead of the randomly published loopback port. The local-binary fixture
keeps default absolute redirects. Both use the unchanged routing snippet and the
same strict destination assertions; this is not a production configuration edit.

For separately authorized host configuration maintenance, the owner must inspect
the intended server/regex precedence and run `sudo nginx -t` before any reload,
then repeat existing-site and app smoke checks. This reference is not an instruction
to modify the already-working production host during V1 finalization.
