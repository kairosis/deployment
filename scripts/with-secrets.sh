#!/usr/bin/env bash
#
# Decrypts secrets/secrets.enc.yaml and exports each key/value as an environment
# variable for the duration of the wrapped command. Nothing is written to disk.
#
#   ./scripts/with-secrets.sh docker compose up -d
#   ./scripts/with-secrets.sh pulumi -C pulumi up
#   ./scripts/with-secrets.sh env | grep NEO4J   # sanity check
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SECRETS_FILE="$REPO_ROOT/secrets/secrets.enc.yaml"

command -v sops >/dev/null 2>&1 || {
  echo "error: 'sops' is not installed. See https://github.com/getsops/sops/releases" >&2
  exit 1
}
[[ -f "$SECRETS_FILE" ]] || {
  echo "error: $SECRETS_FILE not found. Run ./scripts/setup-secrets.sh first." >&2
  exit 1
}
[[ $# -gt 0 ]] || {
  echo "usage: $0 <command> [args...]" >&2
  exit 1
}

exec sops exec-env "$SECRETS_FILE" "$*"
