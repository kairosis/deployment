#!/usr/bin/env bash
#
# One-time secrets setup using SOPS + age.
#
#   - generates an age keypair (if you don't already have one)
#   - writes the public key into .sops.yaml
#   - creates secrets/secrets.enc.yaml from the template and encrypts it
#
# Safe to re-run: it never overwrites an existing key or an existing
# encrypted secrets file.
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

AGE_KEY_FILE="${SOPS_AGE_KEY_FILE:-$HOME/.config/sops/age/keys.txt}"
SECRETS_FILE="secrets/secrets.enc.yaml"
TEMPLATE_FILE="secrets/secrets.example.yaml"

# ── Preflight ────────────────────────────────────────────────────────────────
command -v age-keygen >/dev/null 2>&1 || {
  echo "error: 'age' is not installed. See https://github.com/FiloSottile/age" >&2
  exit 1
}
command -v sops >/dev/null 2>&1 || {
  echo "error: 'sops' is not installed. See https://github.com/getsops/sops/releases" >&2
  exit 1
}

# ── 1. Generate the age key if needed ────────────────────────────────────────
if [[ ! -f "$AGE_KEY_FILE" ]]; then
  echo "› Generating age key at $AGE_KEY_FILE"
  mkdir -p "$(dirname "$AGE_KEY_FILE")"
  age-keygen -o "$AGE_KEY_FILE" 2>/dev/null
  chmod 600 "$AGE_KEY_FILE"
else
  echo "› Reusing existing age key at $AGE_KEY_FILE"
fi

PUBLIC_KEY="$(age-keygen -y "$AGE_KEY_FILE")"
echo "› Your age public key: $PUBLIC_KEY"

# ── 2. Point .sops.yaml at the public key ────────────────────────────────────
if grep -q "age1REPLACE_WITH_YOUR_PUBLIC_KEY" .sops.yaml; then
  # portable in-place sed (works on both GNU and BSD sed)
  sed -i.bak "s|age1REPLACE_WITH_YOUR_PUBLIC_KEY|$PUBLIC_KEY|" .sops.yaml
  rm -f .sops.yaml.bak
  echo "› Wrote public key into .sops.yaml"
else
  echo "› .sops.yaml already has a recipient — leaving it as-is"
fi

# ── 3. Create and encrypt the secrets file ───────────────────────────────────
if [[ -f "$SECRETS_FILE" ]]; then
  echo "› $SECRETS_FILE already exists — not overwriting."
  echo "  Edit it with: sops $SECRETS_FILE"
else
  echo "› Creating $SECRETS_FILE from template and encrypting"
  cp "$TEMPLATE_FILE" "$SECRETS_FILE"
  sops --encrypt --in-place "$SECRETS_FILE"
  echo "  Edit it with: sops $SECRETS_FILE"
fi

cat <<EOF

Done. Next steps:
  • Edit real values:     sops $SECRETS_FILE
  • Run compose:          ./scripts/with-secrets.sh docker compose up -d
  • Run pulumi:           ./scripts/with-secrets.sh pulumi -C pulumi up

Back up $AGE_KEY_FILE somewhere safe — without it you cannot decrypt.
EOF
