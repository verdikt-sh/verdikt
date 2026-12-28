import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ServerUpdateRefusedException } from "@repo/core/modules/server-update/domain/server-update/server-update.exceptions";
import type { ServerUpdateService } from "@repo/core/modules/server-update/server-update.service";
import {
  ServerSessionEndedException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = CONNECTED_ORGANISATION_ID;
const ORIGIN = `https://${CONNECT_INPUT.server}`;

function published(version: string, { notes = "", isInstallable = true } = {}) {
  return {
    version: `v${version}`,
    url: `https://example.com/${version}`,
    notes,
    isInstallable,
  };
}

function runs(version: string, startedAt: string | null = null) {
  return {
    way: "compose" as const,
    run: { version, state: "updating" as const, startedAt, failure: null },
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

  function unanswered(): void {
    vi.spyOn(booted.server.updates, "start").mockImplementation(async () => {
      await serve({ answers: "unreachable" });
      return { ok: false, failure: "unreachable" };
    });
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
    await expect(updatesOf().read(ORG)).resolves.toEqual({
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
    });
  });

  it("offers nothing when the server runs the newest one, or does not say its version", async () => {
    await serve({ release: "0.9.0" });
    await booted.service.check(ORG);
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      offered: null,
      progress: null,
    });

    await serve({ release: "0.0.0" });
    await booted.service.check(ORG);
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      offered: null,
    });
  });

  it("leaves the update to the admin when the server is too old to know how", async () => {
    await serve({ features: [] });
    await booted.service.check(ORG);

    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      way: "none",
      offered: { version: "0.9.0" },
    });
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

    await expect(updatesOf().read(ORG)).resolves.toBeNull();
  });

  it("follows the update it started, through a restart, until it is acknowledged", async () => {
    await updatesOf().start(ORG, "0.9.0");
    expect(booted.server.updates.started).toEqual(["0.9.0"]);
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: { from: "0.8.0", to: "0.9.0", phase: "updating" },
    });

    await serve({ release: "0.9.0", serverUpdate: { migrating: true } });
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: { phase: "migrating" },
    });

    await serve({ release: "0.9.0" });
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      offered: null,
      progress: { phase: "done" },
    });

    await updatesOf().acknowledge(ORG);
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: null,
    });
  });

  it("follows an update another admin started as one started here", async () => {
    await serve({ serverUpdate: runs("0.9.0") });
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: { from: "0.8.0", to: "0.9.0", phase: "updating" },
    });

    await serve({ answers: "unreachable" });
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: { from: "0.8.0", to: "0.9.0", phase: "updating" },
    });

    await serve({ release: "0.9.0" });
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: { from: "0.8.0", to: "0.9.0", phase: "done" },
    });
  });

  it("does not follow again a run that was already late", async () => {
    await serve({ serverUpdate: runs("0.9.0", "2025-12-31T23:00:00.000Z") });

    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: null,
    });
  });

  it("says it does not know the way when the server offers one and does not say it", async () => {
    const updates = updatesOf();
    await serve({ serverUpdate: { migrating: true } });
    await expect(updates.read(ORG)).resolves.toMatchObject({
      way: "unknown",
      offered: { version: "0.9.0" },
    });

    await serve({});
    await expect(updates.read(ORG)).resolves.toMatchObject({ way: "compose" });

    await serve({ answers: "unreachable" });
    await expect(updates.read(ORG)).resolves.toMatchObject({
      version: "0.8.0",
      way: "compose",
    });
  });

  it("follows an update whose start got no answer", async () => {
    unanswered();

    await updatesOf().start(ORG, "0.9.0");
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: { from: "0.8.0", to: "0.9.0", phase: "updating" },
    });
  });

  it("keeps nothing of an update asked of a server that does not answer", async () => {
    await serve({ answers: "unreachable" });

    await expect(updatesOf().start(ORG, "0.9.0")).rejects.toThrow(
      ServerUnreachableException,
    );
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: null,
    });
  });

  it("ends the session the server no longer knows, and keeps nothing", async () => {
    vi.spyOn(booted.server.updates, "start").mockResolvedValue({
      ok: false,
      failure: "unauthorized",
    });
    booted.server.revoked.add(ORIGIN);

    await expect(updatesOf().start(ORG, "0.9.0")).rejects.toThrow(
      ServerSessionEndedException,
    );
    await expect(updatesOf().read(ORG)).resolves.toBeNull();
  });

  it("asks a server it follows only its version and its update, and checks it whole once at the end", async () => {
    const updates = updatesOf();
    await updates.start(ORG, "0.9.0");
    booted.server.calls.length = 0;

    await updates.read(ORG);
    expect(booted.server.calls).toEqual([`compatibility ${ORIGIN}`]);

    await serve({ release: "0.9.0" });
    await updates.read(ORG);
    await updates.read(ORG);
    await vi.waitFor(() => {
      expect(booted.server.calls.filter((call) => call === "me")).toHaveLength(
        1,
      );
    });
  });

  it("stops following an update long after it is late", async () => {
    const updates = updatesOf();
    await updates.start(ORG, "0.9.0");

    booted.clock.advance(20 * 60_000);
    await expect(updates.read(ORG)).resolves.toMatchObject({
      progress: { phase: "late", isWatched: true },
    });

    booted.clock.advance(60 * 60_000);
    await expect(updates.read(ORG)).resolves.toMatchObject({
      progress: { phase: "late", isWatched: false },
    });
  });

  it("still updates a server too old for this app", async () => {
    await serve({ protocol: 0 });
    await booted.service.check(ORG);
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      way: "compose",
      offered: { version: "0.9.0" },
    });

    await updatesOf().start(ORG, "0.9.0");
    expect(booted.server.updates.started).toEqual(["0.9.0"]);

    await serve({ release: "0.9.0" });
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: { phase: "done" },
    });
    await expect(booted.service.connection(ORG)).resolves.toMatchObject({
      incompatibility: null,
    });
  });

  it("keeps nothing of an update the server refused", async () => {
    await serve({ serverUpdate: { way: "compose", refusal: "pinned" } });

    await expect(updatesOf().start(ORG, "0.9.0")).rejects.toThrow(
      ServerUpdateRefusedException,
    );
    await expect(updatesOf().read(ORG)).resolves.toMatchObject({
      progress: null,
    });
  });
});
