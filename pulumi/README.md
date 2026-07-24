# Pulumi — Neo4j (TypeScript)

A basic [Pulumi](https://www.pulumi.com/) program that provisions, via the
Docker provider:

- a **Neo4j** container (`neo4j:5-community` by default),
- a **MinIO** container (`minio/minio:latest` by default) for object storage,
- a **Qdrant** container (`qdrant/qdrant:latest` by default) vector database,
- a **Traefik** reverse proxy (`traefik:v3.1` by default) that fronts the HTTP
  UIs via Docker label discovery,
- an **Authelia** SSO provider (`authelia/authelia:4.38` by default) wired into
  Traefik as `forwardAuth` middleware,
- a **shared bridge network** (`kairosis-net`) so the containers can reach each
  other by name (e.g. `bolt://kairosis-neo4j:7687`, `http://kairosis-minio:9000`),
- **on-disk volumes** bind-mounted under `./data` (Neo4j `data`/`logs`, MinIO
  `data`, Qdrant `data`, Authelia `data`).

## Reverse proxy (Traefik) + SSO (Authelia)

Traefik listens on port 80 (the `web` entrypoint) and routes by hostname using
`*.<domain>` rules; its dashboard is on port 8080. Authelia protects the UIs:
Traefik delegates auth to it through the `authelia@docker` `forwardAuth`
middleware, so any unauthenticated request is redirected to the Authelia portal
before it reaches the service.

| URL | Routes to | Auth |
|-----|-----------|------|
| http://auth.example.com | Authelia portal | — |
| http://neo4j.example.com | Neo4j Browser (7474) | SSO |
| http://minio.example.com | MinIO console (9001) | SSO |
| http://s3.example.com | MinIO S3 API (9000) | open (programmatic clients) |
| http://qdrant.example.com | Qdrant dashboard/REST (6333) | SSO |
| http://localhost:8080 | Traefik dashboard | open (insecure API) |

Routing is driven by `traefik.*` labels on each container; Traefik discovers
them through the Docker socket (mounted read-only).

### Domain + hosts entries

**Authelia SSO requires a dotted domain** — it rejects `localhost` for session
cookies, and every protected service must live under the same parent domain as
the auth cookie. The default `domain` is therefore `example.com`. Point the
sub-domains at your machine by adding to `/etc/hosts`:

```
127.0.0.1 auth.example.com neo4j.example.com minio.example.com s3.example.com qdrant.example.com
```

If you set a different `domain`, also update the three `example.com` references
in `pulumi/authelia/configuration.yml` to match.

### Users and secrets

The sample login is `authelia` / `authelia` — **change it.** Edit
`pulumi/authelia/users_database.yml` and generate a fresh hash with:

```bash
docker run --rm authelia/authelia:4.38 \
  authelia crypto hash generate argon2 --password 'your-password'
```

Authelia's three secrets (`AUTHELIA_JWT_SECRET`, `AUTHELIA_SESSION_SECRET`,
`AUTHELIA_STORAGE_ENCRYPTION_KEY`) come from the environment (SOPS via
`scripts/with-secrets.sh`) or Pulumi config; insecure dev fallbacks are used if
neither is set. The dashboard and Authelia's dev notifier (which writes reset
links to `data/authelia/notification.txt` instead of sending email) are meant
for local use — harden both before any real deployment.

## Project layout

```
pulumi/
  index.ts              orchestrator — creates the network, wires services, exports outputs
  src/
    config.ts           all config keys, defaults, and secret resolution
    volume.ts           shared on-disk bind-volume helper
    services/
      neo4j.ts          one factory per service
      minio.ts
      qdrant.ts
      authelia.ts
      traefik.ts
  authelia/             Authelia config mounted read-only into the container
```

Each service module exports a `create<Service>(args)` factory that owns its
image, container, volumes, and Traefik labels. `index.ts` just passes the
relevant config slice from `src/config.ts` and wires dependencies.

## Prerequisites

- [Pulumi CLI](https://www.pulumi.com/docs/install/)
- Node.js 18+
- Docker running locally

## Usage

```bash
cd pulumi
npm install

# First time only — pick a local (passphrase-less) state backend if you like:
#   pulumi login --local

pulumi stack init dev

# Set a Neo4j password (stored encrypted in the stack config):
pulumi config set neo4jPassword <your-password> --secret

pulumi up
```

Then open the browser at the `browserUrl` output (defaults to
http://localhost:8474) and connect over Bolt at `boltUrl`
(defaults to `bolt://localhost:8687`).

## Configuration

| Key            | Default              | Description                                  |
|----------------|----------------------|----------------------------------------------|
| `neo4jImage`   | `neo4j:5-community`  | Neo4j image to run                           |
| `neo4jPassword`| `changeme` (secret)  | Password for the `neo4j` user                |
| `httpPort`     | `8474`               | Host port mapped to Neo4j Browser (7474)     |
| `boltPort`     | `8687`               | Host port mapped to Bolt (7687)              |
| `minioImage`   | `minio/minio:latest` | MinIO image to run                           |
| `minioRootUser`| `kairosis`           | MinIO root user                              |
| `minioPassword`| `changeme` (secret)  | MinIO root password (min 8 chars)            |
| `minioApiPort` | `9100`               | Host port mapped to the S3 API (9000)        |
| `minioConsolePort` | `9101`           | Host port mapped to the console (9001)       |
| `qdrantImage`  | `qdrant/qdrant:latest` | Qdrant image to run                        |
| `qdrantHttpPort` | `6333`             | Host port mapped to the REST API/dashboard (6333) |
| `qdrantGrpcPort` | `6334`             | Host port mapped to gRPC (6334)              |
| `traefikImage` | `traefik:v3.1`       | Traefik image to run                         |
| `traefikHttpPort` | `80`              | Host port for the Traefik `web` entrypoint   |
| `traefikDashboardPort` | `8080`       | Host port for the Traefik dashboard/API      |
| `autheliaImage` | `authelia/authelia:4.38` | Authelia image to run                   |
| `autheliaJwtSecret` | dev fallback (secret) | Reset-password JWT secret            |
| `autheliaSessionSecret` | dev fallback (secret) | Session secret                   |
| `autheliaStorageKey` | dev fallback (secret) | Storage encryption key (≥ 20 chars) |
| `domain`       | `example.com`        | Domain suffix for router host rules          |
| `dataPath`     | `./data`             | Host directory holding the on-disk volumes   |

Secrets are also picked up from environment variables when running under
`scripts/with-secrets.sh` (SOPS): `NEO4J_PASSWORD`, `MINIO_SECRET_KEY`,
`AUTHELIA_JWT_SECRET`, `AUTHELIA_SESSION_SECRET`, `AUTHELIA_STORAGE_ENCRYPTION_KEY`.

## Tear down

```bash
pulumi destroy
```

The `./data` directory is left on disk so your graph survives a `destroy`.
Remove it manually if you want a clean slate.
