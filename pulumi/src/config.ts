import * as path from "path";
import * as pulumi from "@pulumi/pulumi";

// ─────────────────────────────────────────────────────────────────────────────
// Centralized configuration for the whole stack.
//
// Each service module imports the slice it needs from here, so all config keys,
// defaults, and secret-resolution rules live in one place.
// ─────────────────────────────────────────────────────────────────────────────

const config = new pulumi.Config();

/**
 * Resolve a secret with a consistent precedence across every service:
 *   1. an environment variable — supplied by SOPS via `scripts/with-secrets.sh`
 *   2. a Pulumi native secret  — `pulumi config set <key> <value> --secret`
 *   3. an insecure dev fallback
 */
function secret(envVar: string, configKey: string, fallback: string): pulumi.Output<string> {
    const fromEnv = process.env[envVar];
    if (fromEnv) {
        return pulumi.secret(fromEnv);
    }
    return config.getSecret(configKey) ?? pulumi.secret(fallback);
}

/** Host directory that backs every on-disk volume. */
export const dataPath = config.get("dataPath") ?? path.join(process.cwd(), "data");

/**
 * Domain suffix used to build router host rules. Authelia SSO requires a dotted
 * domain (it rejects `localhost` for session cookies) and every protected
 * service must sit under the same parent domain as the auth cookie — so the
 * default is `example.com`. Add matching /etc/hosts entries (see README).
 */
export const domain = config.get("domain") ?? "example.com";

export const neo4j = {
    image: config.get("neo4jImage") ?? "neo4j:5-community",
    httpPort: config.getNumber("httpPort") ?? 8474, // Neo4j Browser -> 7474
    boltPort: config.getNumber("boltPort") ?? 8687, // Bolt protocol -> 7687
    password: secret("NEO4J_PASSWORD", "neo4jPassword", "changeme"),
};

export const minio = {
    image: config.get("minioImage") ?? "minio/minio:latest",
    rootUser: config.get("minioRootUser") ?? "kairosis",
    apiPort: config.getNumber("minioApiPort") ?? 9100, // S3 API  -> 9000
    consolePort: config.getNumber("minioConsolePort") ?? 9101, // Console -> 9001
    password: secret("MINIO_SECRET_KEY", "minioPassword", "changeme"),
};

export const qdrant = {
    image: config.get("qdrantImage") ?? "qdrant/qdrant:latest",
    httpPort: config.getNumber("qdrantHttpPort") ?? 6333, // REST API + dashboard
    grpcPort: config.getNumber("qdrantGrpcPort") ?? 6334, // gRPC
};

export const traefik = {
    image: config.get("traefikImage") ?? "traefik:v3.1",
    httpPort: config.getNumber("traefikHttpPort") ?? 80, // web entrypoint
    dashboardPort: config.getNumber("traefikDashboardPort") ?? 8080, // dashboard/API
};

export const authelia = {
    image: config.get("autheliaImage") ?? "authelia/authelia:4.38",
    // Each secret ≥ the length Authelia's validator requires.
    jwtSecret: secret("AUTHELIA_JWT_SECRET", "autheliaJwtSecret", "insecure-dev-jwt-secret-change-me"),
    sessionSecret: secret("AUTHELIA_SESSION_SECRET", "autheliaSessionSecret", "insecure-dev-session-secret-change-me"),
    storageKey: secret(
        "AUTHELIA_STORAGE_ENCRYPTION_KEY",
        "autheliaStorageKey",
        "insecure-dev-storage-encryption-key-change-me",
    ),
};

/** Traefik middleware (defined by Authelia's labels) that enforces SSO. */
export const autheliaMiddleware = "authelia@docker";
