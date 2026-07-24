import * as path from "path";
import * as docker from "@pulumi/docker";
import { bindVolume } from "../volume";

export interface QdrantArgs {
    network: docker.Network;
    dataPath: string;
    domain: string;
    image: string;
    httpPort: number;
    grpcPort: number;
    /** Traefik middleware chain applied to the dashboard/REST router (e.g. "authelia@docker"). */
    middlewares?: string;
}

/**
 * Qdrant vector database. Storage lives on disk under `dataPath/qdrant`. The
 * REST API + dashboard (6333) and gRPC (6334) are exposed on host ports;
 * Traefik also routes qdrant.<domain> to the dashboard. In-cluster consumers
 * reach it directly at `http://kairosis-qdrant:6333`, so protecting the proxied
 * route with SSO does not affect them.
 */
export function createQdrant(args: QdrantArgs): docker.Container {
    const data = bindVolume("qdrant-data", path.join(args.dataPath, "qdrant"));

    const image = new docker.RemoteImage("qdrant-image", {
        name: args.image,
        keepLocally: true,
    });

    const labels = [
        { label: "traefik.enable", value: "true" },
        { label: "traefik.http.routers.qdrant.rule", value: `Host(\`qdrant.${args.domain}\`)` },
        { label: "traefik.http.routers.qdrant.entrypoints", value: "web" },
        { label: "traefik.http.services.qdrant.loadbalancer.server.port", value: "6333" },
    ];
    if (args.middlewares) {
        labels.push({ label: "traefik.http.routers.qdrant.middlewares", value: args.middlewares });
    }

    return new docker.Container("qdrant", {
        name: "kairosis-qdrant",
        image: image.imageId,
        restart: "unless-stopped",
        networksAdvanced: [{ name: args.network.name }],
        ports: [
            { internal: 6333, external: args.httpPort }, // REST API + dashboard
            { internal: 6334, external: args.grpcPort }, // gRPC
        ],
        volumes: [{ volumeName: data.name, containerPath: "/qdrant/storage" }],
        labels,
    });
}
