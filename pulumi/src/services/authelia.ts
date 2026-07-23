import * as path from "path";
import * as pulumi from "@pulumi/pulumi";
import * as docker from "@pulumi/docker";
import { bindVolume } from "../volume";

export interface AutheliaArgs {
    network: docker.Network;
    dataPath: string;
    domain: string;
    image: string;
    jwtSecret: pulumi.Input<string>;
    sessionSecret: pulumi.Input<string>;
    storageKey: pulumi.Input<string>;
    /** Directory holding configuration.yml and users_database.yml (mounted read-only). */
    configDir: string;
}

/**
 * Authelia SSO / forward-auth provider. Traefik delegates authentication to it
 * via the forward-auth middleware defined by the labels below (`authelia@docker`).
 * Config files are mounted read-only; the sqlite session/regulation store lives
 * on disk under `dataPath/authelia`. The three required secrets come in as env
 * vars.
 */
export function createAuthelia(args: AutheliaArgs): docker.Container {
    const data = bindVolume("authelia-data", path.join(args.dataPath, "authelia"));

    const image = new docker.RemoteImage("authelia-image", {
        name: args.image,
        keepLocally: true,
    });

    return new docker.Container("authelia", {
        name: "kairosis-authelia",
        image: image.imageId,
        restart: "unless-stopped",
        command: ["--config=/config/configuration.yml"],
        envs: [
            pulumi.interpolate`AUTHELIA_IDENTITY_VALIDATION_RESET_PASSWORD_JWT_SECRET=${args.jwtSecret}`,
            pulumi.interpolate`AUTHELIA_SESSION_SECRET=${args.sessionSecret}`,
            pulumi.interpolate`AUTHELIA_STORAGE_ENCRYPTION_KEY=${args.storageKey}`,
        ],
        // Alias `authelia` so Traefik's forward-auth address can use a stable host.
        networksAdvanced: [{ name: args.network.name, aliases: ["authelia"] }],
        volumes: [
            {
                hostPath: path.join(args.configDir, "configuration.yml"),
                containerPath: "/config/configuration.yml",
                readOnly: true,
            },
            {
                hostPath: path.join(args.configDir, "users_database.yml"),
                containerPath: "/config/users_database.yml",
                readOnly: true,
            },
            { volumeName: data.name, containerPath: "/data" },
        ],
        // Routes auth.<domain> to the portal and defines the forward-auth
        // middleware that the other routers reference as `authelia@docker`.
        labels: [
            { label: "traefik.enable", value: "true" },
            { label: "traefik.http.routers.authelia.rule", value: `Host(\`auth.${args.domain}\`)` },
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
}
