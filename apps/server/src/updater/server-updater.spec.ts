import { afterEach, describe, expect, it, vi } from "vitest";

import { DockerEngine } from "~/updater/docker-engine";
import { ServerUpdater } from "~/updater/server-updater";
import {
  digestOf,
  type FakeDocker,
  openFakeDocker,
} from "~/updater/test-utils/fake-docker";

const STARTED_AT = new Date("2026-03-01T08:00:00Z");

const info = vi.fn();

let docker: FakeDocker;

afterEach(async () => {
  await docker.close();
});

function updaterOf(
  limits: { newServerLimitMs?: number; oldServerLimitMs?: number } = {},
): ServerUpdater {
  return new ServerUpdater({
    docker: new DockerEngine(docker.socketPath()),
    project: docker.project(),
    logger: { info, warn: vi.fn(), error: vi.fn() },
    now: () => STARTED_AT,
    pollMs: 1,
    ...limits,
  });
}

async function updated(version: string): Promise<ServerUpdater> {
  const updater = updaterOf();
  await expect(updater.start(version)).resolves.toBeNull();
  await updater.settled();
  return updater;
}

describe("ServerUpdater", () => {
  it("replaces the server by the published version, with the settings, folders and networks it had", async () => {
    docker = await openFakeDocker();
    docker.publish("0.9.0");

    const updater = await updated("0.9.0");

    expect(updater.run).toMatchObject({
      version: "0.9.0",
      digest: digestOf("0.9.0"),
      state: "done",
      startedAt: STARTED_AT.toISOString(),
      failure: null,
    });
    expect(info).toHaveBeenCalledWith("the server was updated", {
      version: "0.9.0",
      digest: digestOf("0.9.0"),
    });
    expect(docker.installed()).toBe("0.9.0");
    expect(docker.containers).toHaveLength(1);
    const server = docker.server();
    expect(server).toMatchObject({
      imageId: "sha256:0.9.0",
      reference: "verdikt-server:installed",
      status: "running",
      hostConfig: { Binds: ["blob-data:/var/lib/verdikt/blobs:rw"] },
      networks: {
        northwind_default: { Aliases: ["server"] },
        northwind_updates: { Aliases: ["server"] },
      },
    });
    expect(server?.labels["com.docker.compose.image"]).toBe("sha256:0.9.0");
    expect(server?.env).toContain("LOG_LEVEL=debug");
    expect(server?.env).not.toContain("VERDIKT_APP_VERSION=0.8.0");
  });

  it("puts the old server back when the new one crashes", async () => {
    docker = await openFakeDocker();
    docker.publish("0.9.0");
    docker.broken.add("0.9.0");

    const updater = await updated("0.9.0");

    expect(updater.run).toMatchObject({
      state: "failed",
      failure: "not-ready",
    });
    expect(docker.installed()).toBe("0.8.0");
    expect(docker.containers).toHaveLength(1);
    expect(docker.server()).toMatchObject({
      imageId: "sha256:0.8.0",
      status: "running",
      health: "healthy",
    });
  });

  it("says the server is stopped when the old one does not come back either", async () => {
    docker = await openFakeDocker();
    docker.publish("0.9.0");
    docker.broken.add("0.9.0").add("0.8.0");

    const updater = await updated("0.9.0");

    expect(updater.run).toMatchObject({ state: "failed", failure: "stopped" });
  });

  it("installs the image its tag named first, even when the tag moves meanwhile", async () => {
    docker = await openFakeDocker();
    docker.publish("0.9.0");
    docker.movesAfterResolve = "0.6.6";

    await updated("0.9.0");

    expect(docker.installed()).toBe("0.9.0");
  });

  it("leaves the server alone when the version is not published", async () => {
    docker = await openFakeDocker();

    const updater = await updated("0.9.0");

    expect(updater.run).toMatchObject({
      state: "failed",
      failure: "image-missing",
    });
    expect(docker.asked.some((call) => call.endsWith("/stop"))).toBe(false);
  });

  it("leaves the server alone when the image holds another version than its name", async () => {
    docker = await openFakeDocker();
    docker.publish("0.9.0", "0.7.0");

    const updater = await updated("0.9.0");

    expect(updater.run).toMatchObject({ failure: "image-missing" });
    expect(docker.server()).toMatchObject({ imageId: "sha256:0.8.0" });
  });

  it.each(["0.8.0", "0.7.9", "1.0.0-beta.1", "latest", "0.9.0@sha256:ab", ""])(
    "refuses %j, which is no release above the server's",
    async (version) => {
      docker = await openFakeDocker();

      await expect(updaterOf().start(version)).resolves.toBe("version-refused");
      expect(docker.asked.some((call) => call.includes("/images/"))).toBe(
        false,
      );
    },
  );

  it("refuses a server that does not run the installed image", async () => {
    docker = await openFakeDocker({ reference: "verdikt-server:local" });
    docker.publish("0.9.0");

    await expect(updaterOf().start("0.9.0")).resolves.toBe("other-image");
  });

  it("runs one update at a time", async () => {
    docker = await openFakeDocker();
    docker.publish("0.9.0");
    const updater = updaterOf();

    const answers = await Promise.all([
      updater.start("0.9.0"),
      updater.start("0.9.0"),
    ]);
    await updater.settled();

    expect(answers).toEqual([null, "running"]);
  });

  it("puts the old server back when it was cut short before the new one existed", async () => {
    docker = await openFakeDocker();
    const [old] = docker.containers;
    if (old !== undefined) {
      old.name = `${old.name}-before-update`;
      old.status = "exited";
    }

    const updater = updaterOf();
    await updater.recover();
    await updater.settled();

    expect(updater.run).toMatchObject({
      state: "failed",
      failure: "interrupted",
    });
    expect(docker.server()).toMatchObject({ status: "running" });
  });

  it("finishes the update when it was cut short after the new server started", async () => {
    docker = await openFakeDocker();
    docker.publish("0.9.0");
    docker.bootsAlone = false;
    const first = updaterOf({ newServerLimitMs: 20 });
    await first.start("0.9.0");
    await first.settled();
    expect(docker.containers).toHaveLength(2);

    docker.settleBoot();
    const second = updaterOf();
    await second.recover();
    await second.settled();

    expect(second.run).toMatchObject({ version: "0.9.0", state: "done" });
    expect(docker.containers).toHaveLength(1);
  });

  it("has nothing to finish after a whole update", async () => {
    docker = await openFakeDocker();
    const updater = updaterOf();

    await updater.recover();

    expect(updater.run).toBeNull();
  });
});
