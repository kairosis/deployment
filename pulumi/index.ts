import * as path from "path";
import * as pulumi from "@pulumi/pulumi";
import * as docker from "@pulumi/docker";

// ─────────────────────────────────────────────────────────────────────────────
// Configuration
//
//   pulumi config set neo4jPassword <value> --secret
//   pulumi config set neo4jImage neo4j:5-community
//   pulumi config set dataPath /absolute/path/on/disk   (optional)
// ─────────────────────────────────────────────────────────────────────────────

const config = new pulumi.Config();

const neo4jImage = config.get("neo4jImage") ?? "neo4j:5-community";

// Password resolution order:
//   1. NEO4J_PASSWORD env var — supplied by SOPS via `scripts/with-secrets.sh`
//   2. Pulumi native secret  — `pulumi config set neo4jPassword <v> --secret`
//   3. fallback "changeme"
const neo4jPassword = process.env.NEO4J_PASSWORD
    ? pulumi.secret(process.env.NEO4J_PASSWORD)
    : config.getSecret("neo4jPassword") ?? pulumi.secret("changeme");

// Host ports (mirrors the docker-compose defaults in this repo).
const httpPort = config.getNumber("httpPort") ?? 8474; // Neo4j Browser  -> 7474
const boltPort = config.getNumber("boltPort") ?? 8687; // Bolt protocol  -> 7687

// Where the volumes live on disk. Defaults to ./data next to this program so the
// data survives `pulumi destroy` and is easy to find.
const dataPath = config.get("dataPath") ?? path.join(process.cwd(), "data");

// ─────────────────────────────────────────────────────────────────────────────
// Shared network
//
// A user-defined bridge network so every container in the stack can reach the
// others by container name (e.g. `bolt://neo4j:7687`).
// ─────────────────────────────────────────────────────────────────────────────

const network = new docker.Network("kairosis-net", {
    name: "kairosis-net",
});

// ─────────────────────────────────────────────────────────────────────────────
// Volumes on disk
//
// Docker named volumes with a `local` driver bound to host directories. This
// keeps Neo4j's data and logs on the host filesystem under `dataPath` rather
// than inside the container's writable layer.
// ─────────────────────────────────────────────────────────────────────────────

const neo4jData = new docker.Volume("neo4j-data", {
    name: "neo4j-data",
    driver: "local",
    driverOpts: {
        type: "none",
        device: path.join(dataPath, "neo4j", "data"),
        o: "bind",
    },
});

const neo4jLogs = new docker.Volume("neo4j-logs", {
    name: "neo4j-logs",
    driver: "local",
    driverOpts: {
        type: "none",
        device: path.join(dataPath, "neo4j", "logs"),
        o: "bind",
    },
});

// ─────────────────────────────────────────────────────────────────────────────
// Neo4j image + container
// ─────────────────────────────────────────────────────────────────────────────

const image = new docker.RemoteImage("neo4j-image", {
    name: neo4jImage,
    keepLocally: true,
});

const neo4j = new docker.Container("neo4j", {
    name: "kairosis-neo4j",
    image: image.imageId,
    restart: "unless-stopped",
    envs: [
        pulumi.interpolate`NEO4J_AUTH=neo4j/${neo4jPassword}`,
        `NEO4J_PLUGINS=["apoc"]`,
        `NEO4J_dbms_security_procedures_unrestricted=apoc.*`,
    ],
    networksAdvanced: [{ name: network.name }],
    ports: [
        { internal: 7474, external: httpPort }, // HTTP browser
        { internal: 7687, external: boltPort }, // Bolt
    ],
    volumes: [
        { volumeName: neo4jData.name, containerPath: "/data" },
        { volumeName: neo4jLogs.name, containerPath: "/logs" },
    ],
    healthcheck: {
        tests: ["CMD-SHELL", "wget -q --spider http://localhost:7474 || exit 1"],
        interval: "10s",
        timeout: "5s",
        retries: 10,
    },
});

// ─────────────────────────────────────────────────────────────────────────────
// Outputs
// ─────────────────────────────────────────────────────────────────────────────

export const containerName = neo4j.name;
export const networkName = network.name;
export const browserUrl = pulumi.interpolate`http://localhost:${httpPort}`;
export const boltUrl = pulumi.interpolate`bolt://localhost:${boltPort}`;
export const volumePath = dataPath;
