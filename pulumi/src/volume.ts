import * as docker from "@pulumi/docker";

/**
 * A Docker named volume with a `local` driver bound to a host directory. This
 * keeps a container's data on the host filesystem (under `device`) rather than
 * inside the container's writable layer, so it survives `pulumi destroy`.
 */
export function bindVolume(name: string, device: string): docker.Volume {
    return new docker.Volume(name, {
        name,
        driver: "local",
        driverOpts: {
            type: "none",
            device,
            o: "bind",
        },
    });
}
