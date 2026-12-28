import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type FakeCloudRun,
  openFakeCloudRun,
} from "~/server-update/test-utils/fake-cloud-run";
import { versionOf } from "~/server-update/test-utils/server-update-contract";

import { CloudRunServerUpdateAdapter } from "./cloud-run-server-update.adapter";

let cloudRun: FakeCloudRun;

afterEach(() => {
  cloudRun.close();
});

function updatesOf(): CloudRunServerUpdateAdapter {
  return new CloudRunServerUpdateAdapter({
    service: "verdikt",
    logger: { warn: vi.fn() },
    apiOrigin: cloudRun.origin(),
    metadataOrigin: cloudRun.origin(),
  });
}

describe("CloudRunServerUpdateAdapter", () => {
  it("changes the tag of the image and nothing else of the service", async () => {
    cloudRun = await openFakeCloudRun();

    await updatesOf().start(versionOf("0.9.0"));

    expect(cloudRun.patches).toEqual([
      {
        query: "?updateMask=template&forceNewRevision=true",
        template: {
          serviceAccount: "verdikt@a-project.iam.gserviceaccount.com",
          containers: [
            {
              image:
                "europe-west1-docker.pkg.dev/a-project/ghcr/verdikt-sh/verdikt-server:0.9.0",
              env: [{ name: "LOG_LEVEL", value: "info" }],
              resources: { limits: { memory: "1Gi" } },
            },
          ],
        },
      },
    ]);
  });

  it.each([
    "europe-west1-docker.pkg.dev/a-project/verdikt/server:0.8.0",
    "docker.io/verdikt-sh/verdikt-server:0.8.0",
    "ghcr.io/verdikt-sh/verdikt-server@sha256:abcd",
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
