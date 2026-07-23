# Pulumi — Neo4j (TypeScript)

A basic [Pulumi](https://www.pulumi.com/) program that provisions, via the
Docker provider:

- a **Neo4j** container (`neo4j:5-community` by default),
- a **MinIO** container (`minio/minio:latest` by default) for object storage,
- a **Traefik** reverse proxy (`traefik:v3.1` by default) that fronts the HTTP
  UIs via Docker label discovery,
- a **shared bridge network** (`kairosis-net`) so the containers can reach each
  other by name (e.g. `bolt://kairosis-neo4j:7687`, `http://kairosis-minio:9000`),
- **on-disk volumes** bind-mounted under `./data` (Neo4j `data`/`logs`, MinIO `data`).

## Reverse proxy (Traefik)

Traefik listens on port 80 (the `web` entrypoint) and routes by hostname using
`*.<domain>` rules (default `domain` is `localhost`, which resolves to
127.0.0.1 in browsers). Its dashboard is on port 8080.

| URL | Routes to |
|-----|-----------|
| http://neo4j.localhost | Neo4j Browser (7474) |
| http://minio.localhost | MinIO console (9001) |
| http://s3.localhost | MinIO S3 API (9000) |
| http://localhost:8080 | Traefik dashboard |

Routing is driven by `traefik.*` labels on each container; Traefik discovers
them through the Docker socket (mounted read-only). The dashboard runs with
`--api.insecure` for local convenience — lock it down before any real deployment.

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
| `traefikImage` | `traefik:v3.1`       | Traefik image to run                         |
| `traefikHttpPort` | `80`              | Host port for the Traefik `web` entrypoint   |
| `traefikDashboardPort` | `8080`       | Host port for the Traefik dashboard/API      |
| `domain`       | `localhost`          | Domain suffix for router host rules          |
| `dataPath`     | `./data`             | Host directory holding the on-disk volumes   |

Both passwords are also picked up from the `NEO4J_PASSWORD` / `MINIO_SECRET_KEY`
environment variables when running under `scripts/with-secrets.sh` (SOPS).

## Tear down

```bash
pulumi destroy
```

The `./data` directory is left on disk so your graph survives a `destroy`.
Remove it manually if you want a clean slate.
