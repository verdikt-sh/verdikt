import { once } from "node:events";

import { vi } from "vitest";

import { openFakeCloudRun } from "~/server-update/test-utils/fake-cloud-run";
import { describeServerUpdate } from "~/server-update/test-utils/server-update-contract";
import { DockerEngine } from "~/updater/docker-engine";
import { ServerUpdater } from "~/updater/server-updater";
import { openFakeDocker } from "~/updater/test-utils/fake-docker";
import { originOf } from "~/updater/test-utils/origin-of";
import { UpdaterDoor } from "~/updater/updater-door";

import { CloudRunServerUpdateAdapter } from "./cloud-run-server-update.adapter";
import { ComposeServerUpdateAdapter } from "./compose-server-update.adapter";
import { InMemoryServerUpdateAdapter } from "./in-memory-server-update.adapter";

const SECRET = "s".repeat(32);

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

describeServerUpdate({
  name: "in memory",
  open: () => {
    const updates = new InMemoryServerUpdateAdapter();
    return Promise.resolve({
      updates,
      succeed: () => Promise.resolve(updates.settle(null)),
      fail: () => Promise.resolve(updates.settle("not-ready")),
      close: () => Promise.resolve(),
    });
  },
});

describeServerUpdate({
  name: "on Cloud Run",
  open: async () => {
    const cloudRun = await openFakeCloudRun();
    return {
      updates: new CloudRunServerUpdateAdapter({
        service: "verdikt",
        logger,
        apiOrigin: cloudRun.origin(),
        metadataOrigin: cloudRun.origin(),
        registryOrigin: cloudRun.origin(),
      }),
      succeed: () =>
        Promise.resolve(cloudRun.settle({ state: "CONDITION_SUCCEEDED" })),
      fail: () =>
        Promise.resolve(
          cloudRun.settle({
            state: "CONDITION_FAILED",
            revisionReason: "HEALTH_CHECK_CONTAINER_ERROR",
          }),
        ),
      close: () => Promise.resolve(cloudRun.close()),
    };
  },
});

describeServerUpdate({
  name: "with Docker compose",
  open: async () => {
    const docker = await openFakeDocker();
    docker.publish("0.9.0");
    docker.bootsAlone = false;
    const updater = new ServerUpdater({
      docker: new DockerEngine(docker.socketPath()),
      project: docker.project(),
      logger,
      now: () => new Date(),
      pollMs: 1,
    });
    const door = new UpdaterDoor({ updater, secret: SECRET, logger }).server();
    door.listen(0, "127.0.0.1");
    await once(door, "listening");
    const settle = async (): Promise<void> => {
      docker.bootsAlone = true;
      docker.settleBoot();
      await updater.settled();
    };
    return {
      updates: new ComposeServerUpdateAdapter({
        updaterOrigin: originOf(door),
        secret: SECRET,
        logger,
      }),
      succeed: settle,
      fail: () => {
        docker.broken.add("0.9.0");
        return settle();
      },
      close: async () => {
        await settle();
        door.closeAllConnections();
        door.close();
        await docker.close();
      },
    };
  },
});
