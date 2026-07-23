import * as docker from "@pulumi/docker";
import * as pulumi from "@pulumi/pulumi";

export interface TraefikArgs {
    network: docker.Network;
    image: string;
    httpPort: number;
    dashboardPort: number;
    /** Containers Traefik should start after (so their labels exist on first watch). */
    dependsOn: pulumi.Resource[];
}

/**
 * Traefik reverse proxy. Discovers the other containers on the shared network
 * through the Docker socket (read-only) and their `traefik.*` labels. The `web`
 * entrypoint listens on port 80; the dashboard/API is exposed on `dashboardPort`.
 */
export function createTraefik(args: TraefikArgs): docker.Container {
    const image = new docker.RemoteImage("traefik-image", {
        name: args.image,
        keepLocally: true,
    });

    return new docker.Container(
        "traefik",
        {
            name: "kairosis-traefik",
            image: image.imageId,
            restart: "unless-stopped",
            command: [
                "--api.dashboard=true",
                "--api.insecure=true", // dashboard on :8080 — fine for local dev, lock down for prod
                "--providers.docker=true",
                "--providers.docker.exposedbydefault=false",
                "--providers.docker.network=kairosis-net",
                "--entrypoints.web.address=:80",
            ],
            networksAdvanced: [{ name: args.network.name }],
            ports: [
                { internal: 80, external: args.httpPort }, // web entrypoint
                { internal: 8080, external: args.dashboardPort }, // dashboard/API
            ],
            // Read-only access to the Docker socket so Traefik can watch containers.
            volumes: [
                {
                    hostPath: "/var/run/docker.sock",
                    containerPath: "/var/run/docker.sock",
                    readOnly: true,
                },
            ],
        },
        { dependsOn: args.dependsOn },
    );
}
