# Free-space protection for trusted personal deployments

Use the **[self-service deployment runbook](SELF_SERVICE_DEPLOYMENT.md)** for
owner deployment/recovery commands. This page defines the shared storage policy.

This system runs on an ordinary Linux filesystem without quota administration.
Bootstrap installs a root-owned `/etc/personal-apps/storage.json`:

```json
{ "minFreeBytes": 3221225472 }
```

The default reserve is **3 GiB**. The owner can set another positive integer byte
count in this file; retain 3 GiB or more for this shared host unless there is a
reviewed reason to reduce it. A missing file uses the same 3 GiB default. Invalid,
legacy quota-shaped, symlinked or non-root/writable policy files fail closed.
No mount, filesystem feature, package, daemon, or background process is required.

## Admission checks

Inside the deployment's global lock, the helper first performs routine stale
upload and retention cleanup, then uses Python `os.statvfs` to check the actual
filesystem. Available bytes are `f_bavail * f_frsize`, excluding root-reserved
blocks; free inodes use `f_favail`. Apps, releases and incoming must be real
directories on that same filesystem.

- **Before rsync:** require reserve + two copies of the maximum artifact
  (100 MiB payload + 2 MiB manifest) + 64 MiB safety overhead. At default settings,
  this is **3 GiB + 268 MiB**, plus at least 30,002 free inodes.
- **Before activation:** validate the incoming artifact, then recheck under the
  same lock before creating staging: reserve + one maximum artifact copy +
  64 MiB overhead, or **3 GiB + 166 MiB**, plus 20,001 free inodes. Incoming bytes
  already occupy disk and are reflected in the current availability reading.
- Publication renames the staging directory on the same filesystem; it does not
  create a third copy. The artifact is revalidated before the atomic app switch.
- Insufficient space, inode capacity, a filesystem error, or invalid policy blocks
  the operation. The guard never deletes active or protected previous releases
  to satisfy its check. Status and rollback remain available for recovery.

## Accepted limitation: this is not a quota

**Free-space checks and artifact validation do not strictly bound received bytes.**
The rsync receiver can write an unexpectedly oversized or malicious transfer
before post-upload artifact validation. Another host process can also consume
space after a check. The global lock coordinates this deployment system only.
Timeouts, checks, inventory limits and retention do not guarantee prevention of
disk exhaustion, and there is no claim of strict upload storage isolation.

This weaker protection is intentionally accepted for **mutually trusted personal
repositories and dedicated restricted deployment credentials**. Protect those
credentials, review workflow/source changes, keep builds small, and monitor host
space. Do not use this account for untrusted users or repositories. Strong
host-enforced quotas would require a separate owner decision; this template does
not enable or require them. The known host has a 25 GB ext4 root filesystem with
roughly 11 GB available; that reported snapshot exceeds the admission threshold,
but every deployment checks current availability rather than trusting that report.

## Retention and recovery

Five releases per app are retained, protecting the active release and actual
predecessor first, then the newest remaining releases. No aggressive space-driven
pruning overrides this protection. Old rollback targets outside that set become
unavailable. Uploads/staging directories older than 24 hours are cleaned before
uploads/activation and after successful activation. The rsync receiver retains
the global lock even if its gateway exits; active uploads cannot overlap cleanup.
The receiver has a five-minute I/O timeout and the gateway a five-minute timeout.

For quiet hosts or recovery, the owner may use the restricted command:

`deploy-static cleanup`, sent with the explicitly verified SSH host/port/key
options in [runbook step 21](SELF_SERVICE_DEPLOYMENT.md#21-diagnose-failures-without-weakening-safeguards).

No scheduled process is required. If admission still fails, investigate `df -h`
and `df -i` and existing-site usage; do not delete protected releases or lower the
reserve blindly. A failed oversized upload can remain until its stale lifetime
expires. Manual intervention, if needed urgently, must occur with deployment
stopped and reviewed paths. Existing sites and their data are outside this helper.

The owner has declined quota-related filesystem changes. No quota packages,
loopback mounts, remounts, repartitioning or containers are part of this policy.
