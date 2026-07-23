import * as path from "path";
import * as pulumi from "@pulumi/pulumi";
import * as docker from "@pulumi/docker";
import { bindVolume } from "../volume";

export interface Neo4jArgs {
    network: docker.Network;
    dataPath: string;
    domain: string;
    image: string;
    httpPort: number;
    boltPort: number;
    password: pulumi.Input<string>;
    /** Traefik middleware chain applied to the browser router (e.g. "authelia@docker"). */
    middlewares?: string;
}

/**
 * Neo4j graph database. Data and logs live on disk; the browser (7474) is
 * exposed both directly (host port) and via Traefik at `neo4j.<domain>`.
 */
export function createNeo4j(args: Neo4jArgs): docker.Container {
    const data = bindVolume("neo4j-data", path.join(args.dataPath, "neo4j", "data"));
    const logs = bindVolume("neo4j-logs", path.join(args.dataPath, "neo4j", "logs"));

    const image = new docker.RemoteImage("neo4j-image", {
        name: args.image,
        keepLocally: true,
    });

    const labels = [
        { label: "traefik.enable", value: "true" },
        { label: "traefik.http.routers.neo4j.rule", value: `Host(\`neo4j.${args.domain}\`)` },
        { label: "traefik.http.routers.neo4j.entrypoints", value: "web" },
        { label: "traefik.http.services.neo4j.loadbalancer.server.port", value: "7474" },
    ];
    if (args.middlewares) {
        labels.push({ label: "traefik.http.routers.neo4j.middlewares", value: args.middlewares });
    }

    return new docker.Container("neo4j", {
        name: "kairosis-neo4j",
        image: image.imageId,
        restart: "unless-stopped",
        envs: [
            pulumi.interpolate`NEO4J_AUTH=neo4j/${args.password}`,
            `NEO4J_PLUGINS=["apoc"]`,
            `NEO4J_dbms_security_procedures_unrestricted=apoc.*`,
        ],
        networksAdvanced: [{ name: args.network.name }],
        ports: [
            { internal: 7474, external: args.httpPort }, // HTTP browser
            { internal: 7687, external: args.boltPort }, // Bolt
        ],
        volumes: [
            { volumeName: data.name, containerPath: "/data" },
            { volumeName: logs.name, containerPath: "/logs" },
        ],
        labels,
        healthcheck: {
            tests: ["CMD-SHELL", "wget -q --spider http://localhost:7474 || exit 1"],
            interval: "10s",
            timeout: "5s",
            retries: 10,
        },
    });
}
