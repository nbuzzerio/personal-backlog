#!/usr/bin/env bash
set -euo pipefail
# Ubuntu/Debian; review then run --check, then explicitly --apply as root.
mode="${1:---check}"
[[ "$mode" == --check || "$mode" == --apply ]] || { echo 'Use --check or --apply' >&2; exit 1; }
source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
account=personal-deploy
root=/srv/personal-apps
for command in python3 rsync nginx sshd install useradd runuser; do
  command -v "$command" >/dev/null || { echo "Missing prerequisite: $command" >&2; exit 1; }
done
python3 -c 'import sys; sys.exit("Python 3.8+ is required" if sys.version_info < (3, 8) else 0)'
[[ $(id -u) == 0 ]] || { echo 'Run with sudo (check is read-only).' >&2; exit 1; }
nginx -t
sshd -t
if id "$account" >/dev/null 2>&1; then
  echo "Account $account already exists; inspect it rather than overwriting it." >&2
  exit 1
fi
for path in "$root" /usr/local/lib/personal-apps /usr/local/bin/deploy-static /etc/personal-apps /etc/nginx/snippets/personal-apps.conf; do
  [[ ! -e "$path" && ! -L "$path" ]] || { echo "Refusing to overwrite $path" >&2; exit 1; }
done
echo "Plan: create locked non-root $account, $root/{apps,releases,incoming}, root-owned Python helpers and Nginx snippet."
echo 'No existing Nginx file will be changed. No service will be reloaded. No Node or pnpm will be installed.'
[[ "$mode" == --apply ]] || exit 0
useradd --create-home --shell /bin/sh "$account"
passwd -l "$account" >/dev/null
install -d -o "$account" -g "$account" -m 0755 "$root" "$root/apps" "$root/releases"
install -d -o "$account" -g "$account" -m 0700 "$root/incoming"
install -d -o root -g root -m 0755 /usr/local/lib/personal-apps
install -o root -g root -m 0755 "$source_dir/deploy_static.py" /usr/local/lib/personal-apps/deploy_static.py
install -o root -g root -m 0755 "$source_dir/ssh_gateway.py" /usr/local/lib/personal-apps/ssh_gateway.py
install -o root -g root -m 0644 "$source_dir/storage_guard.py" /usr/local/lib/personal-apps/storage_guard.py
install -d -o root -g root -m 0755 /etc/personal-apps
install -o root -g root -m 0644 "$source_dir/storage.example.json" /etc/personal-apps/storage.json
ln -s /usr/local/lib/personal-apps/deploy_static.py /usr/local/bin/deploy-static
install -d -o root -g root -m 0755 /etc/nginx/snippets
install -o root -g root -m 0644 "$source_dir/nginx/personal-apps.conf" /etc/nginx/snippets/personal-apps.conf
# Root owns authorized_keys so the deployment account cannot remove restrictions.
install -d -o root -g root -m 0755 "/home/$account/.ssh"
install -o root -g root -m 0644 /dev/null "/home/$account/.ssh/authorized_keys"
chown root:root "/home/$account"
chmod 0755 "/home/$account"
echo 'Bootstrap installed. Follow docs/droplet-bootstrap.md to add the restricted key and include the snippet.'
echo 'Free-space reserve defaults to 3 GiB. GitHub deployment requires ENABLE_DEPLOYMENT=true; review docs/storage-policy.md.'
