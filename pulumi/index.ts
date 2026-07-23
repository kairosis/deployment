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

// MinIO
const minioImage = config.get("minioImage") ?? "minio/minio:latest";
const minioRootUser = config.get("minioRootUser") ?? "kairosis";
const minioApiPort = config.getNumber("minioApiPort") ?? 9100; // S3 API   -> 9000
const minioConsolePort = config.getNumber("minioConsolePort") ?? 9101; // Console  -> 9001

// Password resolution mirrors Neo4j:
//   1. MINIO_SECRET_KEY env var — supplied by SOPS via `scripts/with-secrets.sh`
//   2. Pulumi native secret     — `pulumi config set minioPassword <v> --secret`
//   3. fallback "changeme"
const minioPassword = process.env.MINIO_SECRET_KEY
    ? pulumi.secret(process.env.MINIO_SECRET_KEY)
    : config.getSecret("minioPassword") ?? pulumi.secret("changeme");

// Traefik reverse proxy
const traefikImage = config.get("traefikImage") ?? "traefik:v3.1";
const traefikHttpPort = config.getNumber("traefikHttpPort") ?? 80; // web entrypoint
const traefikDashboardPort = config.getNumber("traefikDashboardPort") ?? 8080; // dashboard/API
// Domain suffix used to build router host rules. Authelia SSO requires a dotted
// domain (it rejects `localhost` for session cookies) and every protected
// service must sit under the same parent domain as the auth cookie — so the
// default is `example.com`. Add matching /etc/hosts entries pointing the
// sub-domains at 127.0.0.1 (see README).
const domain = config.get("domain") ?? "example.com";

// Authelia — SSO / forward-auth provider fronted by Traefik.
const autheliaImage = config.get("autheliaImage") ?? "authelia/authelia:4.38";

// Authelia requires three secrets. Resolution mirrors the other services:
//   1. AUTHELIA_* env var — supplied by SOPS via `scripts/with-secrets.sh`
//   2. Pulumi native secret
//   3. insecure dev fallback (long enough to pass Authelia's validation)
const autheliaJwtSecret = process.env.AUTHELIA_JWT_SECRET
    ? pulumi.secret(process.env.AUTHELIA_JWT_SECRET)
    : config.getSecret("autheliaJwtSecret") ?? pulumi.secret("insecure-dev-jwt-secret-change-me");
const autheliaSessionSecret = process.env.AUTHELIA_SESSION_SECRET
    ? pulumi.secret(process.env.AUTHELIA_SESSION_SECRET)
    : config.getSecret("autheliaSessionSecret") ?? pulumi.secret("insecure-dev-session-secret-change-me");
const autheliaStorageKey = process.env.AUTHELIA_STORAGE_ENCRYPTION_KEY
    ? pulumi.secret(process.env.AUTHELIA_STORAGE_ENCRYPTION_KEY)
    : config.getSecret("autheliaStorageKey") ?? pulumi.secret("insecure-dev-storage-encryption-key-change-me");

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
    // Traefik routes neo4j.<domain> to the Neo4j Browser (7474), protected by
    // Authelia SSO via the `authelia@docker` forward-auth middleware.
    labels: [
        { label: "traefik.enable", value: "true" },
        { label: "traefik.http.routers.neo4j.rule", value: `Host(\`neo4j.${domain}\`)` },
        { label: "traefik.http.routers.neo4j.entrypoints", value: "web" },
        { label: "traefik.http.routers.neo4j.middlewares", value: "authelia@docker" },
        { label: "traefik.http.services.neo4j.loadbalancer.server.port", value: "7474" },
    ],
    healthcheck: {
        tests: ["CMD-SHELL", "wget -q --spider http://localhost:7474 || exit 1"],
        interval: "10s",
        timeout: "5s",
        retries: 10,
    },
});

// ─────────────────────────────────────────────────────────────────────────────
// MinIO — object storage (claim-check for large events)
//
// Shares the same `kairosis-net` network, so other containers reach it at
// `http://kairosis-minio:9000`. Data lives on disk under `dataPath/minio`.
// ─────────────────────────────────────────────────────────────────────────────

const minioData = new docker.Volume("minio-data", {
    name: "minio-data",
    driver: "local",
    driverOpts: {
        type: "none",
        device: path.join(dataPath, "minio", "data"),
        o: "bind",
    },
});

const minioRemoteImage = new docker.RemoteImage("minio-image", {
    name: minioImage,
    keepLocally: true,
});

const minio = new docker.Container("minio", {
    name: "kairosis-minio",
    image: minioRemoteImage.imageId,
    restart: "unless-stopped",
    command: ["server", "/data", "--console-address", ":9001"],
    envs: [
        `MINIO_ROOT_USER=${minioRootUser}`,
        pulumi.interpolate`MINIO_ROOT_PASSWORD=${minioPassword}`,
    ],
    networksAdvanced: [{ name: network.name }],
    ports: [
        { internal: 9000, external: minioApiPort }, // S3 API
        { internal: 9001, external: minioConsolePort }, // Console
    ],
    volumes: [{ volumeName: minioData.name, containerPath: "/data" }],
    // Traefik routes minio.<domain> to the console (9001) and s3.<domain> to
    // the S3 API (9000). Two routers, two services on the same container.
    // The console is protected by Authelia SSO; the S3 API is left open so
    // programmatic clients (which can't do interactive login) keep working.
    labels: [
        { label: "traefik.enable", value: "true" },
        { label: "traefik.http.routers.minio-console.rule", value: `Host(\`minio.${domain}\`)` },
        { label: "traefik.http.routers.minio-console.entrypoints", value: "web" },
        { label: "traefik.http.routers.minio-console.service", value: "minio-console" },
        { label: "traefik.http.routers.minio-console.middlewares", value: "authelia@docker" },
        { label: "traefik.http.services.minio-console.loadbalancer.server.port", value: "9001" },
        { label: "traefik.http.routers.minio-s3.rule", value: `Host(\`s3.${domain}\`)` },
        { label: "traefik.http.routers.minio-s3.entrypoints", value: "web" },
        { label: "traefik.http.routers.minio-s3.service", value: "minio-s3" },
        { label: "traefik.http.services.minio-s3.loadbalancer.server.port", value: "9000" },
    ],
    healthcheck: {
        tests: ["CMD", "mc", "ready", "local"],
        interval: "10s",
        timeout: "10s",
        retries: 10,
    },
});

// ─────────────────────────────────────────────────────────────────────────────
// Authelia — SSO / forward-auth provider
//
// Traefik delegates authentication to Authelia via the forward-auth middleware
// defined by the labels below (`authelia@docker`). Config files are mounted
// read-only; the sqlite session/regulation store lives on disk under
// `dataPath/authelia`. The three required secrets come in as env vars.
// ─────────────────────────────────────────────────────────────────────────────

const autheliaData = new docker.Volume("authelia-data", {
    name: "authelia-data",
    driver: "local",
    driverOpts: {
        type: "none",
        device: path.join(dataPath, "authelia"),
        o: "bind",
    },
});

const autheliaRemoteImage = new docker.RemoteImage("authelia-image", {
    name: autheliaImage,
    keepLocally: true,
});

const authelia = new docker.Container("authelia", {
    name: "kairosis-authelia",
    image: autheliaRemoteImage.imageId,
    restart: "unless-stopped",
    command: ["--config=/config/configuration.yml"],
    envs: [
        pulumi.interpolate`AUTHELIA_IDENTITY_VALIDATION_RESET_PASSWORD_JWT_SECRET=${autheliaJwtSecret}`,
        pulumi.interpolate`AUTHELIA_SESSION_SECRET=${autheliaSessionSecret}`,
        pulumi.interpolate`AUTHELIA_STORAGE_ENCRYPTION_KEY=${autheliaStorageKey}`,
    ],
    // Alias `authelia` so Traefik's forward-auth address can use a stable host.
    networksAdvanced: [{ name: network.name, aliases: ["authelia"] }],
    volumes: [
        {
            hostPath: path.resolve(__dirname, "authelia", "configuration.yml"),
            containerPath: "/config/configuration.yml",
            readOnly: true,
        },
        {
            hostPath: path.resolve(__dirname, "authelia", "users_database.yml"),
            containerPath: "/config/users_database.yml",
            readOnly: true,
        },
        { volumeName: autheliaData.name, containerPath: "/data" },
    ],
    // Routes auth.<domain> to the portal and defines the forward-auth middleware
    // that the other routers reference as `authelia@docker`.
    labels: [
        { label: "traefik.enable", value: "true" },
        { label: "traefik.http.routers.authelia.rule", value: `Host(\`auth.${domain}\`)` },
        { label: "traefik.http.routers.authelia.entrypoints", value: "web" },
        { label: "traefik.http.services.authelia.loadbalancer.server.port", value: "9091" },
        {
            label: "traefik.http.middlewares.authelia.forwardauth.address",
            value: "http://authelia:9091/api/authz/forward-auth",
        },
        { label: "traefik.http.middlewares.authelia.forwardauth.trustForwardHeader", value: "true" },
        {
            label: "traefik.http.middlewares.authelia.forwardauth.authResponseHeaders",
            value: "Remote-User,Remote-Groups,Remote-Name,Remote-Email",
        },
    ],
});

// ─────────────────────────────────────────────────────────────────────────────
// Traefik — reverse proxy
//
// Discovers the other containers on `kairosis-net` through the Docker socket
// (read-only) and their `traefik.*` labels. The `web` entrypoint listens on
// port 80; the dashboard/API is exposed on `traefikDashboardPort`.
// ─────────────────────────────────────────────────────────────────────────────

const traefikRemoteImage = new docker.RemoteImage("traefik-image", {
    name: traefikImage,
    keepLocally: true,
});

const traefik = new docker.Container("traefik", {
    name: "kairosis-traefik",
    image: traefikRemoteImage.imageId,
    restart: "unless-stopped",
    command: [
        "--api.dashboard=true",
        "--api.insecure=true", // dashboard on :8080 — fine for local dev, lock down for prod
        "--providers.docker=true",
        "--providers.docker.exposedbydefault=false",
        "--providers.docker.network=kairosis-net",
        "--entrypoints.web.address=:80",
    ],
    networksAdvanced: [{ name: network.name }],
    ports: [
        { internal: 80, external: traefikHttpPort }, // web entrypoint
        { internal: 8080, external: traefikDashboardPort }, // dashboard/API
    ],
    // Read-only access to the Docker socket so Traefik can watch containers.
    volumes: [
        {
            hostPath: "/var/run/docker.sock",
            containerPath: "/var/run/docker.sock",
            readOnly: true,
        },
    ],
}, { dependsOn: [neo4j, minio, authelia] });

// ─────────────────────────────────────────────────────────────────────────────
// Outputs
// ─────────────────────────────────────────────────────────────────────────────

export const containerName = neo4j.name;
export const networkName = network.name;
export const browserUrl = pulumi.interpolate`http://localhost:${httpPort}`;
export const boltUrl = pulumi.interpolate`bolt://localhost:${boltPort}`;
export const volumePath = dataPath;

export const minioContainerName = minio.name;
export const minioApiUrl = pulumi.interpolate`http://localhost:${minioApiPort}`;
export const minioConsoleUrl = pulumi.interpolate`http://localhost:${minioConsolePort}`;

export const traefikContainerName = traefik.name;
export const traefikDashboardUrl = pulumi.interpolate`http://localhost:${traefikDashboardPort}`;
// Routed URLs (via the Traefik web entrypoint on port 80).
export const neo4jProxyUrl = `http://neo4j.${domain}`; // SSO-protected
export const minioConsoleProxyUrl = `http://minio.${domain}`; // SSO-protected
export const minioS3ProxyUrl = `http://s3.${domain}`; // open (programmatic access)

export const autheliaContainerName = authelia.name;
export const autheliaPortalUrl = `http://auth.${domain}`;
