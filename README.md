# Kairosis Stack — Deployment

This folder contains a single `docker-compose.yml` that runs the full Kairosis stack: all application services plus the infrastructure they depend on.

---

## Architecture

```
                        ┌──────────────────────────────────────────┐
                        │              RabbitMQ                    │
                        │         (kairosis.topic exchange)        │
                        └──────────┬───────────────────────────────┘
                                   │ publishes
                      ┌────────────▼──────────┐
                      │    kairosis-api        │ ← webhooks / polling
                      │    kairosis-poller     │
                      └────────────────────────┘
                                   │ subscribes
          ┌────────────────────────┼──────────────────────┐
          │                        │                       │
  ┌───────▼───────┐       ┌────────▼────────┐    (future consumers)
  │ arachni-server│       │  mneme-server   │
  │  → Neo4j      │       │  → Qdrant       │
  └───────┬───────┘       └────────┬────────┘
          │                        │
  ┌───────▼───────┐       ┌────────▼────────┐
  │  arachni-web  │       │   mneme-web     │
  └───────────────┘       └─────────────────┘
```

---

## Services & Ports

### Application services

| Container | Image | Host port | Description |
|---|---|---|---|
| `kairosis-api` | `kairosis-api` | **3200** | REST API, webhook receiver, SSE stream |
| `kairosis-dashboard` | `kairosis-dashboard` | **3001** | Connector management UI |
| `kairosis-poller-worker` | `kairosis-poller-worker` | — | Background polling worker (no HTTP port) |
| `arachni-server` | `arachni-server` | **3100** | RabbitMQ → Neo4j ingest + query API |
| `arachni-web` | `arachni-web` | **3101** | Arachni graph explorer UI |
| `mneme-server` | `mneme-server` | **3000** | RabbitMQ → Qdrant ingest + search API |
| `mneme-web` | `mneme-web` | **3002** | Mneme search & upload UI |

### Infrastructure services

| Container | Image | Host port(s) | Description |
|---|---|---|---|
| `kairosis-postgres` | `postgres:16` | **5431** | PostgreSQL (kairosis operational DB) |
| `kairosis-rabbitmq` | `rabbitmq:3.13` | **5671** (AMQP) · **15671** (management UI) | Message broker |
| `kairosis-minio` | `minio/minio` | **9100** (API) · **9101** (console) | Object storage (claim-check large events) |
| `kairosis-neo4j` | `neo4j:5-community` | **8474** (browser) · **8687** (Bolt) | Graph database (Arachni) |
| `kairosis-qdrant` | `qdrant/qdrant` | **6333** (HTTP) · **6334** (gRPC) | Vector database (Mneme) |

---

## Quick start

### 1. Configure environment

```bash
cd deployment
cp .env.example .env
```

Open `.env` and fill in **all required values** (marked below).

### 2. Required values

| Variable | Description | How to generate |
|---|---|---|
| `GHCR_ORG` | GHCR namespace, e.g. `ghcr.io/your-org` | Your GitHub org/username |
| `POSTGRES_PASSWORD` | PostgreSQL password | `openssl rand -base64 24` |
| `RABBITMQ_PASSWORD` | RabbitMQ password | `openssl rand -base64 24` |
| `MINIO_SECRET_KEY` | MinIO root password (≥ 8 chars) | `openssl rand -base64 24` |
| `ENCRYPTION_KEY` | AES-256-GCM key for Kairosis secrets | `openssl rand -hex 32` |
| `NEO4J_PASSWORD` | Neo4j password | any secure string |

### 3. Authenticate with GHCR

```bash
echo $GITHUB_TOKEN | docker login ghcr.io -u YOUR_GITHUB_USERNAME --password-stdin
```

### 4. Start the stack

```bash
docker compose up -d
```

Pull a specific version:

```bash
TAG=1.2.3 docker compose up -d
```

### 5. Verify

```bash
docker compose ps
```

All containers should show `healthy` or `running`. The API has a setup wizard at first boot.

---

## Service URLs (local defaults)

| Service | URL |
|---|---|
| Kairosis API | http://localhost:3200 |
| Kairosis Dashboard | http://localhost:3001 |
| Arachni API | http://localhost:3100 |
| Arachni Web | http://localhost:3101 |
| Mneme API | http://localhost:3000 |
| Mneme Web | http://localhost:3002 |
| RabbitMQ Management | http://localhost:15671 |
| MinIO Console | http://localhost:9101 |
| Neo4j Browser | http://localhost:8474 |
| Qdrant Dashboard | http://localhost:6333/dashboard |

---

## Embedding for Mneme

Mneme requires an embedding model. Two options:

### Ollama (default — free, local)

Install [Ollama](https://ollama.ai) on the host, then:

```bash
ollama pull nomic-embed-text
```

The compose file uses `host.docker.internal` to reach Ollama on the host machine. This works on Docker Desktop (Mac/Windows). On Linux, add `--add-host=host.docker.internal:host-gateway` or use the host's IP address.

### OpenAI

```dotenv
EMBEDDING_PROVIDER=openai
EMBEDDING_MODEL=text-embedding-3-small
OPENAI_API_KEY=sk-...
```

---

## Updating images

Pull the latest images and recreate containers:

```bash
docker compose pull
docker compose up -d
```

To pin a specific version, set `TAG=x.y.z` in `.env` before pulling.

---

## Stopping the stack

```bash
# Stop containers, keep volumes
docker compose down

# Stop containers and delete all data volumes
docker compose down -v
```

---

## A note on NEXT_PUBLIC_API_URL

Next.js bakes `NEXT_PUBLIC_*` environment variables into the client bundle **at build time**. The pre-built GHCR images default to `http://localhost:<port>` for the respective API.

If you're deploying to a remote host or behind a reverse proxy, rebuild the dashboard/web images from source with the correct `NEXT_PUBLIC_API_URL` set, or configure a reverse proxy that exposes all services under a single domain.

---

## Logs

```bash
# All services
docker compose logs -f

# Single service
docker compose logs -f kairosis-api
```
