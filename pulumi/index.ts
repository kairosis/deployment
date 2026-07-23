import * as path from "path";
import * as pulumi from "@pulumi/pulumi";
import * as docker from "@pulumi/docker";

import * as cfg from "./src/config";
import { createNeo4j } from "./src/services/neo4j";
import { createMinio } from "./src/services/minio";
import { createQdrant } from "./src/services/qdrant";
import { createAuthelia } from "./src/services/authelia";
import { createTraefik } from "./src/services/traefik";

// ─────────────────────────────────────────────────────────────────────────────
// Shared network
//
// A user-defined bridge network so every container can reach the others by name
// (e.g. `bolt://kairosis-neo4j:7687`, `http://kairosis-minio:9000`).
// ─────────────────────────────────────────────────────────────────────────────

const network = new docker.Network("kairosis-net", {
    name: "kairosis-net",
});

// ─────────────────────────────────────────────────────────────────────────────
// Services
// ─────────────────────────────────────────────────────────────────────────────

const neo4j = createNeo4j({
    network,
    dataPath: cfg.dataPath,
    domain: cfg.domain,
    image: cfg.neo4j.image,
    httpPort: cfg.neo4j.httpPort,
    boltPort: cfg.neo4j.boltPort,
    password: cfg.neo4j.password,
    middlewares: cfg.autheliaMiddleware,
});

const minio = createMinio({
    network,
    dataPath: cfg.dataPath,
    domain: cfg.domain,
    image: cfg.minio.image,
    rootUser: cfg.minio.rootUser,
    apiPort: cfg.minio.apiPort,
    consolePort: cfg.minio.consolePort,
    password: cfg.minio.password,
    consoleMiddlewares: cfg.autheliaMiddleware,
});

const qdrant = createQdrant({
    network,
    dataPath: cfg.dataPath,
    domain: cfg.domain,
    image: cfg.qdrant.image,
    httpPort: cfg.qdrant.httpPort,
    grpcPort: cfg.qdrant.grpcPort,
    middlewares: cfg.autheliaMiddleware,
});

const authelia = createAuthelia({
    network,
    dataPath: cfg.dataPath,
    domain: cfg.domain,
    image: cfg.authelia.image,
    jwtSecret: cfg.authelia.jwtSecret,
    sessionSecret: cfg.authelia.sessionSecret,
    storageKey: cfg.authelia.storageKey,
    configDir: path.resolve(__dirname, "authelia"),
});

const traefik = createTraefik({
    network,
    image: cfg.traefik.image,
    httpPort: cfg.traefik.httpPort,
    dashboardPort: cfg.traefik.dashboardPort,
    dependsOn: [neo4j, minio, qdrant, authelia],
});

// ─────────────────────────────────────────────────────────────────────────────
// Outputs
// ─────────────────────────────────────────────────────────────────────────────

export const networkName = network.name;

export const containerName = neo4j.name;
export const browserUrl = pulumi.interpolate`http://localhost:${cfg.neo4j.httpPort}`;
export const boltUrl = pulumi.interpolate`bolt://localhost:${cfg.neo4j.boltPort}`;
export const volumePath = cfg.dataPath;

export const minioContainerName = minio.name;
export const minioApiUrl = pulumi.interpolate`http://localhost:${cfg.minio.apiPort}`;
export const minioConsoleUrl = pulumi.interpolate`http://localhost:${cfg.minio.consolePort}`;

export const qdrantContainerName = qdrant.name;
export const qdrantHttpUrl = pulumi.interpolate`http://localhost:${cfg.qdrant.httpPort}`;
export const qdrantDashboardUrl = pulumi.interpolate`http://localhost:${cfg.qdrant.httpPort}/dashboard`;

export const traefikContainerName = traefik.name;
export const traefikDashboardUrl = pulumi.interpolate`http://localhost:${cfg.traefik.dashboardPort}`;
// Routed URLs (via the Traefik web entrypoint on port 80).
export const neo4jProxyUrl = `http://neo4j.${cfg.domain}`; // SSO-protected
export const minioConsoleProxyUrl = `http://minio.${cfg.domain}`; // SSO-protected
export const minioS3ProxyUrl = `http://s3.${cfg.domain}`; // open (programmatic access)
export const qdrantProxyUrl = `http://qdrant.${cfg.domain}`; // SSO-protected

export const autheliaContainerName = authelia.name;
export const autheliaPortalUrl = `http://auth.${cfg.domain}`;
