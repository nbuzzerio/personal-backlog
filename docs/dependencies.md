# Dependency maintenance

Direct dependencies and toolchain versions are exact; transitive versions are
locked in `pnpm-lock.yaml`. pnpm 11 reads settings from `pnpm-workspace.yaml`,
where `engineStrict`, `saveExact`, `pmOnFail`, the local store path, and the
esbuild install-script allowlist live. No app secrets belong in this file.

Two targeted transitive overrides select patched build-tool dependencies:

- `glob` 11.1.0 → 14.0.2 for
  [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4).
- `minimatch` 10.2.6 → 11.0.1 for
  [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).

These cross major versions; lint, tests, and the full Workbox production build
must pass after any change. Remove overrides when upstream dependency ranges
incorporate patched versions. Do not regenerate the lockfile casually in CI.

As of the implementation check on November 13, 2026, npm audit also reports
the low-severity [deepmerge prototype poisoning advisory
GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4).
`deepmerge` 4.3.1 is a transitive **build-only** dependency through Workbox and
Rollup's resolver. The registry has no published patched version; GitHub's
advisory lists no patch. It is not bundled into the application or installed on
the Droplet. Do not use untrusted build configurations/plugins, and upgrade when
a fix is published. This finding is documented rather than silently ignored or
downgraded. Run `pnpm audit --json` to see current findings.

The pinned Playwright versions have explicit pnpm minimum-release-age exceptions
because they were recently published when selected. Keep these exceptions
narrow; they are version pins, not permission to accept arbitrary future versions.

Consult the official [Vite base-path guide](https://vite.dev/guide/build),
[Vite PWA generateSW documentation](https://vite-pwa-org.netlify.app/workbox/generate-sw),
[pnpm settings](https://pnpm.io/settings), and
[Nginx try_files documentation](https://nginx.org/en/docs/http/ngx_http_core_module.html#try_files)
when changing these integration boundaries.
