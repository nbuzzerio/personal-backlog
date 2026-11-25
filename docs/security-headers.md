# Integrating the host's security headers

For normal application onboarding, use the
**[self-service deployment runbook](SELF_SERVICE_DEPLOYMENT.md)**. Do not replace
the already installed host header policy for another app.

The app snippet explicitly includes
`/etc/nginx/snippets/personal-apps-security-headers.conf` in both the static-file
and SPA fallback locations. **The owner must create this file.** Bootstrap does
not write it or change existing host configuration. Until it exists, including
the app snippet makes `nginx -t` fail, preventing an accidental policy drop.

Before the one-time include, inspect `sudo nginx -T` for the selected HTTPS
server and its inherited HTTP-level headers. Copy the applicable existing
`add_header` directives into the new file, preserving their values and `always`
behavior. Include CSP, HSTS, frame policy, referrer policy and Permissions-Policy
where the host uses them. The app locations already set Cache-Control and
X-Content-Type-Options; avoid duplicate copies of those. Do not blindly copy
site-specific CSP nonces or upstream variables: review their applicability to a
static React app. Preserve the policy intent and test the resulting app.

Example only (not an automatic replacement for the actual host policy):

```nginx
add_header Content-Security-Policy "default-src 'self'; frame-ancestors 'none'" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "no-referrer" always;
```

HSTS belongs on the existing HTTPS host and its includeSubDomains choice must be
reviewed by the owner. If the host intentionally lacks a particular header,
do not invent requirements; explicitly document the chosen policy in the file.
Use a root-owned 0644 file. This explicit include works with older Nginx versions
including the existing host's 1.18 and does not require `add_header_inherit` from newer releases.

Run `nginx -t` before reloading. Check the existing site and app root, deep links,
JS/CSS, service worker, and missing asset responses using `curl -I`. Verify the
expected policies and absence of duplicate/conflicting headers. Revisit this
shared include whenever the host's policy changes; adding another app needs no
new Nginx location or header file.

The real Nginx integration test supplies the same CSP, HSTS, frame and referrer
policies at parent scope and in the required include, then asserts their values
on existing-site, static, fallback, worker and 404 responses. It does not depend
on accidental inheritance. See [Nginx header inheritance](https://nginx.org/en/docs/http/ngx_http_headers_module.html).
