# Secrets management (SOPS + age)

Secrets for both the **compose stack** and the **Pulumi** program are stored in
one encrypted file, `secrets/secrets.enc.yaml`, using
[SOPS](https://github.com/getsops/sops) with
[age](https://github.com/FiloSottile/age). The encrypted file is safe to commit;
the age **private key** never is.

## How it works

- `secrets/secrets.enc.yaml` — encrypted values, committed to git.
- `secrets/secrets.example.yaml` — plaintext template listing the keys (no real values).
- `.sops.yaml` — SOPS ruleset; holds your age **public** key (safe to commit).
- Your age **private** key lives at `~/.config/sops/age/keys.txt` — **back it up, never commit it.**

Values are only ever decrypted in memory: `scripts/with-secrets.sh` decrypts and
exports them as environment variables for the wrapped command, writing nothing to disk.

## First-time setup

Install [`sops`](https://github.com/getsops/sops/releases) and
[`age`](https://github.com/FiloSottile/age), then:

```bash
./scripts/setup-secrets.sh
```

This generates your age key (if you don't have one), writes the public key into
`.sops.yaml`, and creates + encrypts `secrets/secrets.enc.yaml` from the template.

Edit real values any time:

```bash
sops secrets/secrets.enc.yaml
```

## Using the secrets

```bash
# Compose — secrets become ${VARS} that docker-compose.yml already references
./scripts/with-secrets.sh docker compose up -d

# Pulumi — index.ts reads NEO4J_PASSWORD from the environment
./scripts/with-secrets.sh pulumi -C pulumi up
```

`docker-compose.yml` still reads its non-secret settings from `.env`, so keep a
`.env` (from `.env.example`) for those — just leave the secret values out of it;
SOPS supplies them at runtime.

## Adding collaborators

Each teammate generates their own age key and sends you their **public** key.
Add every recipient under the `age:` list in `.sops.yaml` (comma- or
newline-separated), then re-encrypt so their key is included:

```bash
sops updatekeys secrets/secrets.enc.yaml
```

## Rotating a secret

```bash
sops secrets/secrets.enc.yaml   # change the value, save
# then redeploy:
./scripts/with-secrets.sh docker compose up -d
```

## Key rotation (re-key the file)

```bash
# after editing recipients in .sops.yaml
sops updatekeys secrets/secrets.enc.yaml
```
