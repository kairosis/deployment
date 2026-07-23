import * as path from "path";
import * as pulumi from "@pulumi/pulumi";
import * as docker from "@pulumi/docker";
import { bindVolume } from "../volume";

export interface MinioArgs {
    network: docker.Network;
    dataPath: string;
    domain: string;
    image: string;
    rootUser: string;
    apiPort: number;
    consolePort: number;
    password: pulumi.Input<string>;
    /** Traefik middleware chain applied to the console router (e.g. "authelia@docker"). */
    consoleMiddlewares?: string;
}

/**
 * MinIO object storage. Traefik routes minio.<domain> to the console (9001) and
 * s3.<domain> to the S3 API (9000). The console is SSO-protected when a
 * middleware is supplied; the S3 API is always left open so programmatic
 * clients (which can't do interactive login) keep working.
 */
export function createMinio(args: MinioArgs): docker.Container {
    const data = bindVolume("minio-data", path.join(args.dataPath, "minio", "data"));

    const image = new docker.RemoteImage("minio-image", {
        name: args.image,
        keepLocally: true,
    });

    const labels = [
        { label: "traefik.enable", value: "true" },
        { label: "traefik.http.routers.minio-console.rule", value: `Host(\`minio.${args.domain}\`)` },
        { label: "traefik.http.routers.minio-console.entrypoints", value: "web" },
        { label: "traefik.http.routers.minio-console.service", value: "minio-console" },
        { label: "traefik.http.services.minio-console.loadbalancer.server.port", value: "9001" },
        { label: "traefik.http.routers.minio-s3.rule", value: `Host(\`s3.${args.domain}\`)` },
        { label: "traefik.http.routers.minio-s3.entrypoints", value: "web" },
        { label: "traefik.http.routers.minio-s3.service", value: "minio-s3" },
        { label: "traefik.http.services.minio-s3.loadbalancer.server.port", value: "9000" },
    ];
    if (args.consoleMiddlewares) {
        labels.push({
            label: "traefik.http.routers.minio-console.middlewares",
            value: args.consoleMiddlewares,
        });
    }

    return new docker.Container("minio", {
        name: "kairosis-minio",
        image: image.imageId,
        restart: "unless-stopped",
        command: ["server", "/data", "--console-address", ":9001"],
        envs: [
            `MINIO_ROOT_USER=${args.rootUser}`,
            pulumi.interpolate`MINIO_ROOT_PASSWORD=${args.password}`,
        ],
        networksAdvanced: [{ name: args.network.name }],
        ports: [
            { internal: 9000, external: args.apiPort }, // S3 API
            { internal: 9001, external: args.consolePort }, // Console
        ],
        volumes: [{ volumeName: data.name, containerPath: "/data" }],
        labels,
        healthcheck: {
            tests: ["CMD", "mc", "ready", "local"],
            interval: "10s",
            timeout: "10s",
            retries: 10,
        },
    });
}
