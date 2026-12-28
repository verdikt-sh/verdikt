import type {
  DockerContainer,
  DockerEndpoint,
  DockerImage,
} from "~/updater/docker-engine";

const IMAGE_LABEL = "com.docker.compose.image";
const SHORT_ID_LENGTH = 12;

export interface Replacement {
  container: Record<string, unknown>;
  otherNetworks: { network: string; endpoint: DockerEndpoint }[];
}

function isSame(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function ownConfig(
  container: DockerContainer,
  image: DockerImage,
): Record<string, unknown> & { Labels: Record<string, string> } {
  const fromImage: Record<string, unknown> = image.Config ?? {};
  const kept = Object.entries(container.Config).filter(
    ([name, value]) =>
      name !== "Image" &&
      !isSame(value, fromImage[name]) &&
      !(
        name === "Hostname" && value === container.Id.slice(0, SHORT_ID_LENGTH)
      ),
  );
  const imageEnv = new Set(image.Config?.Env ?? []);
  const imageLabels = image.Config?.Labels ?? {};
  return {
    ...Object.fromEntries(kept),
    Env: (container.Config.Env ?? []).filter((entry) => !imageEnv.has(entry)),
    Labels: Object.fromEntries(
      Object.entries(container.Config.Labels ?? {}).filter(
        ([name, value]) => imageLabels[name] !== value,
      ),
    ),
  };
}

function ownEndpoint(
  container: DockerContainer,
  { Aliases, IPAMConfig, Links, DriverOpts }: DockerEndpoint,
): DockerEndpoint {
  const shortId = container.Id.slice(0, SHORT_ID_LENGTH);
  return {
    Aliases: (Aliases ?? []).filter((alias) => alias !== shortId),
    IPAMConfig,
    Links,
    DriverOpts,
  };
}

export function replacementOf({
  container,
  image,
  reference,
  imageId,
}: {
  container: DockerContainer;
  image: DockerImage;
  reference: string;
  imageId: string;
}): Replacement {
  const config = ownConfig(container, image);
  const [first = null, ...others] = Object.entries(
    container.NetworkSettings.Networks,
  ).map(([network, endpoint]) => ({
    network,
    endpoint: ownEndpoint(container, endpoint),
  }));
  return {
    container: {
      ...config,
      Labels: { ...config.Labels, [IMAGE_LABEL]: imageId },
      Image: reference,
      HostConfig: container.HostConfig,
      NetworkingConfig: {
        EndpointsConfig:
          first === null ? {} : { [first.network]: first.endpoint },
      },
    },
    otherNetworks: others,
  };
}
