import { afterEach, describe, expect, it, vi } from "vitest";

import {
  digestOf,
  type FakeCloudRun,
  openFakeCloudRun,
} from "~/server-update/test-utils/fake-cloud-run";
import { versionOf } from "~/server-update/test-utils/server-update-contract";

import { CloudRunServerUpdateAdapter } from "./cloud-run-server-update.adapter";

const info = vi.fn();

let cloudRun: FakeCloudRun;

afterEach(() => {
  cloudRun.close();
});

function updatesOf(): CloudRunServerUpdateAdapter {
  return new CloudRunServerUpdateAdapter({
    service: "verdikt",
    logger: { info, warn: vi.fn() },
    apiOrigin: cloudRun.origin(),
    metadataOrigin: cloudRun.origin(),
    registryOrigin: cloudRun.origin(),
  });
}

describe("CloudRunServerUpdateAdapter", () => {
  it("changes the image to the digest of the version, says which version it is, and nothing else of the service", async () => {
    cloudRun = await openFakeCloudRun();

    await updatesOf().start(versionOf("0.9.0"));

    expect(cloudRun.patches).toEqual([
      {
        query: "?updateMask=template&forceNewRevision=true",
        template: {
          annotations: { "verdikt.sh/version": "0.9.0" },
          serviceAccount: "verdikt@a-project.iam.gserviceaccount.com",
          containers: [
            {
              image: `europe-west1-docker.pkg.dev/a-project/ghcr/verdikt-sh/verdikt-server@${digestOf("0.9.0")}`,
              env: [{ name: "LOG_LEVEL", value: "info" }],
              resources: { limits: { memory: "1Gi" } },
            },
          ],
        },
      },
    ]);
    expect(info).toHaveBeenCalledWith("the image of the update was resolved", {
      version: "0.9.0",
      digest: digestOf("0.9.0"),
    });
  });

  it("updates again a service it already moved to a digest", async () => {
    cloudRun = await openFakeCloudRun();
    await updatesOf().start(versionOf("0.9.0"));
    cloudRun.settle({ state: "CONDITION_SUCCEEDED" });
    await expect(updatesOf().read()).resolves.toMatchObject({
      version: "0.9.0",
      digest: digestOf("0.9.0"),
      state: "done",
    });

    cloudRun.publish("0.9.1");
    await expect(updatesOf().start(versionOf("0.9.1"))).resolves.toBeNull();
    await expect(updatesOf().read()).resolves.toMatchObject({
      version: "0.9.1",
    });
  });

  it("refuses a version the registry does not hold, and changes nothing", async () => {
    cloudRun = await openFakeCloudRun();

    await expect(updatesOf().start(versionOf("0.9.7"))).resolves.toBe(
      "version-refused",
    );
    expect(cloudRun.patches).toEqual([]);
  });

  it.each([
    "europe-west1-docker.pkg.dev/a-project/verdikt/server:0.8.0",
    "docker.io/verdikt-sh/verdikt-server:0.8.0",
    "ghcr.io/verdikt-sh/verdikt-server:0.8.0",
    "europe-west1-docker.pkg.dev/a-project/ghcr/verdikt-sh/verdikt-server@sha256:abcd",
  ])("leaves a service that runs %s alone", async (image) => {
    cloudRun = await openFakeCloudRun(image);

    await expect(updatesOf().start(versionOf("0.9.0"))).resolves.toBe(
      "other-image",
    );
    await expect(updatesOf().read()).resolves.toBeNull();
    expect(cloudRun.patches).toEqual([]);
  });

  it("refuses when the traffic is pinned to a revision, which the update would not reach", async () => {
    cloudRun = await openFakeCloudRun();
    cloudRun.traffic = [
      {
        type: "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION",
        revision: "verdikt-00001-abc",
        percent: 100,
      },
    ];

    await expect(updatesOf().start(versionOf("0.9.0"))).resolves.toBe("pinned");
  });

  it.each([
    [403, "not-allowed"],
    [409, "running"],
    [500, "host-unreachable"],
  ])("reads a %i of Google Cloud as %s", async (status, refusal) => {
    cloudRun = await openFakeCloudRun();
    cloudRun.refusesWith = status;

    await expect(updatesOf().start(versionOf("0.9.0"))).resolves.toBe(refusal);
  });

  it("says when the image is missing", async () => {
    cloudRun = await openFakeCloudRun();
    await updatesOf().start(versionOf("0.9.0"));
    cloudRun.settle({ state: "CONDITION_FAILED", reason: "CONTAINER_MISSING" });

    await expect(updatesOf().read()).resolves.toMatchObject({
      state: "failed",
      failure: "image-missing",
    });
  });
});
