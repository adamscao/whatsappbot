#!/usr/bin/env bash
# Deploy the pushed main branch to production, rolling back if the bot does not come up.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

HOST="${DEPLOY_HOST:-horacle}"

[[ -z "$(git status --porcelain)" ]] || { echo "Uncommitted changes, commit them first." >&2; exit 1; }
[[ "$(git branch --show-current)" == main ]] || { echo "Not on main." >&2; exit 1; }
git fetch -q origin
COMMIT="$(git rev-parse HEAD)"
[[ "$COMMIT" == "$(git rev-parse origin/main)" ]] || { echo "main differs from origin/main, push or pull first." >&2; exit 1; }

npm test --silent >/dev/null || { echo "Tests failed, run npm test." >&2; exit 1; }

ssh "$HOST" bash -s -- "$COMMIT" <<'REMOTE'
set -euo pipefail
COMMIT="$1"
ROOT="$HOME/app/wsbot3"
SERVICE=wsbot3.service
cd "$ROOT/src"
# Use the same Node as the service
PATH="$(dirname "$(systemctl --user show "$SERVICE" -p ExecStart --value | grep -oP 'path=\K[^ ;]+')"):$PATH"
export PUPPETEER_SKIP_DOWNLOAD=1

[[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo "Production has local changes, aborting." >&2; git status --short; exit 1; }
PREVIOUS="$(git rev-parse HEAD)"
git fetch -q origin
git merge-base --is-ancestor "$PREVIOUS" "$COMMIT" || { echo "Not a fast-forward, aborting." >&2; exit 1; }

# Install dependencies only when they differ between two commits
install_deps() {
    git diff --quiet "$1" "$2" -- package.json package-lock.json || npm ci --no-audit --no-fund
}

# Start the service and wait until WhatsApp is connected
start_and_wait() {
    local before
    before="$(grep -c 'WhatsApp client is ready' logs/combined.log || true)"
    systemctl --user start "$SERVICE"
    for _ in $(seq 60); do
        sleep 3
        [[ "$(grep -c 'WhatsApp client is ready' logs/combined.log || true)" -gt "$before" ]] && return 0
    done
    return 1
}

echo "Deploying ${PREVIOUS:0:7} -> ${COMMIT:0:7}"
systemctl --user stop "$SERVICE"

mkdir -p "$ROOT/backups"
cp database/whatsapp_bot.sqlite "$ROOT/backups/$(date +%Y%m%d-%H%M%S)-${PREVIOUS:0:7}.sqlite"
ls -1t "$ROOT"/backups/*-???????.sqlite | tail -n +11 | xargs -r rm --

if git merge -q --ff-only "$COMMIT" && install_deps "$PREVIOUS" "$COMMIT" && start_and_wait; then
    echo "OK: ${COMMIT:0:7} is running and connected to WhatsApp"
    exit 0
fi

echo "Deployment failed, rolling back to ${PREVIOUS:0:7}" >&2
tail -n 5 logs/error.log | cut -c1-300 >&2 || true
systemctl --user stop "$SERVICE"
git reset -q --hard "$PREVIOUS"
install_deps "$COMMIT" "$PREVIOUS"
start_and_wait && echo "Rolled back, the old version is running" >&2 || echo "ROLLBACK DID NOT CONNECT, check production" >&2
exit 1
REMOTE
