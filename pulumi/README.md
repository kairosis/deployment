# Pulumi — Neo4j (TypeScript)

A basic [Pulumi](https://www.pulumi.com/) program that provisions, via the
Docker provider:

- a **Neo4j** container (`neo4j:5-community` by default),
- a **shared bridge network** (`kairosis-net`) so other containers can reach it
  by name (e.g. `bolt://kairosis-neo4j:7687`),
- two **on-disk volumes** (`data` and `logs`) bind-mounted under `./data`.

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
| `neo4jImage`   | `neo4j:5-community`  | Docker image to run                          |
| `neo4jPassword`| `changeme` (secret)  | Password for the `neo4j` user                |
| `httpPort`     | `8474`               | Host port mapped to Neo4j Browser (7474)     |
| `boltPort`     | `8687`               | Host port mapped to Bolt (7687)              |
| `dataPath`     | `./data`             | Host directory holding the `data`/`logs` volumes |

## Tear down

```bash
pulumi destroy
```

The `./data` directory is left on disk so your graph survives a `destroy`.
Remove it manually if you want a clean slate.
