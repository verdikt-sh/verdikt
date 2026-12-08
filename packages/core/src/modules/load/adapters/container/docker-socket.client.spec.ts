import { createHash } from "node:crypto";

import {
  type DockerEnvironment,
  type DockerFiles,
  resolveDockerSocket,
} from "@repo/core/modules/load/adapters/container/docker-socket.client";
import { describe, expect, it } from "vitest";

const HOME = "/home/ada";

function environment(
  overrides: Partial<DockerEnvironment> = {},
): DockerEnvironment {
  return {
    home: HOME,
    dockerHost: null,
    dockerContext: null,
    xdgRuntimeDir: null,
    ...overrides,
  };
}

function files(
  contents: Record<string, string>,
  sockets: string[] = [],
): DockerFiles {
  return {
    exists: (path) => Promise.resolve(sockets.includes(path)),
    read: (path) => Promise.resolve(contents[path] ?? null),
  };
}

function metaOf(name: string): string {
  const id = createHash("sha256").update(name).digest("hex");
  return `${HOME}/.docker/contexts/meta/${id}/meta.json`;
}

function meta(host: string): string {
  return JSON.stringify({ Endpoints: { docker: { Host: host } } });
}

describe("resolveDockerSocket", () => {
  it("takes a unix DOCKER_HOST first, even when no file is there yet", async () => {
    await expect(
      resolveDockerSocket(
        environment({
          dockerHost: "unix:///run/user/docker.sock",
          dockerContext: "colima",
        }),
        files({}, ["/var/run/docker.sock"]),
      ),
    ).resolves.toBe("/run/user/docker.sock");
  });

  it("reaches no daemon through a tcp or ssh DOCKER_HOST", async () => {
    for (const dockerHost of ["tcp://10.0.0.2:2376", "ssh://ada@build"]) {
      await expect(
        resolveDockerSocket(
          environment({ dockerHost }),
          files({}, ["/var/run/docker.sock"]),
        ),
      ).resolves.toBeNull();
    }
  });

  it("follows DOCKER_CONTEXT to the host its metadata names", async () => {
    await expect(
      resolveDockerSocket(
        environment({ dockerContext: "orbstack" }),
        files({
          [metaOf("orbstack")]: meta(
            `unix://${HOME}/.orbstack/run/docker.sock`,
          ),
        }),
      ),
    ).resolves.toBe(`${HOME}/.orbstack/run/docker.sock`);
  });

  it("follows the current context of the docker config when no variable names one", async () => {
    await expect(
      resolveDockerSocket(
        environment(),
        files({
          [`${HOME}/.docker/config.json`]: JSON.stringify({
            currentContext: "colima",
          }),
          [metaOf("colima")]: meta(
            `unix://${HOME}/.colima/default/docker.sock`,
          ),
        }),
      ),
    ).resolves.toBe(`${HOME}/.colima/default/docker.sock`);
  });

  it("reaches no daemon through a context whose host is not a unix socket", async () => {
    await expect(
      resolveDockerSocket(
        environment({ dockerContext: "remote" }),
        files({ [metaOf("remote")]: meta("tcp://10.0.0.2:2376") }, [
          "/var/run/docker.sock",
        ]),
      ),
    ).resolves.toBeNull();
  });

  it("falls back to the known sockets, in order, when the context is default, missing or unreadable", async () => {
    await expect(
      resolveDockerSocket(
        environment({ dockerContext: "default" }),
        files({}, [
          "/var/run/docker.sock",
          `${HOME}/.orbstack/run/docker.sock`,
        ]),
      ),
    ).resolves.toBe(`${HOME}/.orbstack/run/docker.sock`);
    await expect(
      resolveDockerSocket(
        environment(),
        files({ [`${HOME}/.docker/config.json`]: "{not json" }, [
          `${HOME}/.colima/default/docker.sock`,
          "/var/run/docker.sock",
        ]),
      ),
    ).resolves.toBe(`${HOME}/.colima/default/docker.sock`);
    await expect(
      resolveDockerSocket(
        environment({ dockerContext: "gone" }),
        files({}, [`${HOME}/.docker/run/docker.sock`]),
      ),
    ).resolves.toBe(`${HOME}/.docker/run/docker.sock`);
  });

  it("ends with the rootless socket, and finds none on a machine without Docker", async () => {
    await expect(
      resolveDockerSocket(
        environment({ xdgRuntimeDir: "/run/user/1000" }),
        files({}, ["/run/user/1000/docker.sock"]),
      ),
    ).resolves.toBe("/run/user/1000/docker.sock");
    await expect(
      resolveDockerSocket(environment(), files({})),
    ).resolves.toBeNull();
  });
});
