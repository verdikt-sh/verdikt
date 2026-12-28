import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ServerUpdateRefusedException } from "@repo/core/modules/server-update/domain/server-update/server-update.exceptions";
import type { ServerUpdateService } from "@repo/core/modules/server-update/server-update.service";
import {
  bootServerService,
  type BootedServer,
  CONNECT_INPUT,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import {
  CONNECTED_ORGANISATION_ID,
  StubCipher,
} from "@repo/core/test-utils/server-testing";
import {
  type FakeReleaseAdapter,
  fakeReleases,
  type FakeServerScriptInput,
  serverUpdatesOf,
} from "@repo/core/test-utils/server-update-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORG = CONNECTED_ORGANISATION_ID;

function published(version: string, { notes = "", isInstallable = true } = {}) {
  return {
    version: `v${version}`,
    url: `https://example.com/${version}`,
    notes,
    isInstallable,
  };
}

describe("ServerUpdateService", () => {
  let directory: string;
  let scriptFile: string;
  let booted: BootedServer;
  let releases: FakeReleaseAdapter;

  async function serve(script: Partial<FakeServerScriptInput>): Promise<void> {
    await writeFile(
      scriptFile,
      JSON.stringify({
        ...SERVER_SCRIPT,
        release: "0.8.0",
        features: ["server-update"],
        accounts: [
          {
            email: CONNECT_INPUT.email,
            password: CONNECT_INPUT.password,
            role: "admin",
          },
        ],
        serverUpdate: {
          way: "compose",
          appVersions: [{ version: "0.0.9", devices: 2 }],
        },
        ...script,
      }),
    );
  }

  function updatesOf(): ServerUpdateService {
    return serverUpdatesOf(booted, releases);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-server-update-"));
    scriptFile = join(directory, "test-server.json");
    releases = fakeReleases();
    releases.past = {
      isWhole: true,
      releases: [
        published("1.0.0-beta.1", { isInstallable: false }),
        published("0.9.0", {
          notes: "### BREAKING CHANGES\n\n* it breaks\n",
        }),
        published("0.8.0"),
      ],
    };
    await serve({});
    booted = await bootServerService({
      directory,
      scriptFile,
      cipher: new StubCipher(),
    });
    await booted.service.connect(CONNECT_INPUT);
  });

  afterEach(async () => {
    await booted.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("offers an admin the newest stable release, never a beta, with what it breaks", async () => {
    await expect(updatesOf().list()).resolves.toEqual([
      {
        orgId: ORG,
        organisation: "Northwind",
        version: "0.8.0",
        way: "compose",
        offered: {
          version: "0.9.0",
          url: "https://example.com/0.9.0",
          breaking: {
            changes: [{ version: "0.9.0", text: "it breaks" }],
            isComplete: true,
          },
          outdatedDevices: null,
        },
        progress: null,
      },
    ]);
  });

  it("offers nothing when the server runs the newest one, or does not say its version", async () => {
    await serve({ release: "0.9.0" });
    await booted.service.check(ORG);
    await expect(updatesOf().list()).resolves.toMatchObject([
      { offered: null, progress: null },
    ]);

    await serve({ release: "0.0.0" });
    await booted.service.check(ORG);
    await expect(updatesOf().list()).resolves.toMatchObject([
      { offered: null },
    ]);
  });

  it("leaves the update to the admin when the server is too old to know how", async () => {
    await serve({ features: [] });
    await booted.service.check(ORG);

    await expect(updatesOf().list()).resolves.toMatchObject([
      { way: "none", offered: { version: "0.9.0" } },
    ]);
  });

  it("tells a member nothing", async () => {
    await serve({
      accounts: [
        {
          email: CONNECT_INPUT.email,
          password: CONNECT_INPUT.password,
          role: "member",
        },
      ],
    });
    await booted.service.check(ORG);

    await expect(updatesOf().list()).resolves.toEqual([]);
  });

  it("follows the update it started, through a restart, until it is acknowledged", async () => {
    await updatesOf().start(ORG, "0.9.0");
    expect(booted.server.updates.started).toEqual(["0.9.0"]);
    await expect(updatesOf().list()).resolves.toMatchObject([
      { progress: { from: "0.8.0", to: "0.9.0", phase: "updating" } },
    ]);

    await serve({ release: "0.9.0", serverUpdate: { migrating: true } });
    await expect(updatesOf().list()).resolves.toMatchObject([
      { progress: { phase: "migrating" } },
    ]);

    await serve({ release: "0.9.0" });
    await expect(updatesOf().list()).resolves.toMatchObject([
      { offered: null, progress: { phase: "done" } },
    ]);

    await updatesOf().acknowledge(ORG);
    await expect(updatesOf().list()).resolves.toMatchObject([
      { progress: null },
    ]);
  });

  it("shows an update another admin started", async () => {
    await serve({
      serverUpdate: {
        way: "cloud-run",
        run: {
          version: "0.9.0",
          state: "updating",
          startedAt: null,
          failure: null,
        },
      },
    });

    await expect(updatesOf().list()).resolves.toMatchObject([
      { way: "cloud-run", progress: { to: "0.9.0", phase: "updating" } },
    ]);
  });

  it("keeps nothing of an update the server refused", async () => {
    await serve({ serverUpdate: { way: "compose", refusal: "pinned" } });

    await expect(updatesOf().start(ORG, "0.9.0")).rejects.toThrow(
      ServerUpdateRefusedException,
    );
    await expect(updatesOf().list()).resolves.toMatchObject([
      { progress: null },
    ]);
  });
});
