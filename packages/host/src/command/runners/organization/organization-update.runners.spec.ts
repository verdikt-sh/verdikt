import { fakeReleasesOf } from "@repo/core/test-utils/server-update-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootConnected,
  type ConnectedBed,
  attachedOrgIdOf,
} from "@repo/host/test/connected-commands";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000f001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000f001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const NEWER = {
  version: "9.10.0",
  url: "https://example.com/9.10.0",
  notes: "### BREAKING CHANGES\n\n* the address of the server changes\n",
  isInstallable: true,
};
const ABLE = {
  features: ["server-update"],
  serverUpdate: { way: "compose" },
};

describe("the commands that update the server of an organization", () => {
  let connected: ConnectedBed;

  beforeEach(async () => {
    connected = await bootConnected({ appChannel: "stable" });
    fakeReleasesOf(connected.bed.app).past = {
      isWhole: true,
      releases: [NEWER],
    };
  });

  afterEach(async () => {
    await connected.close();
  });

  async function serve(changes: object): Promise<void> {
    await connected.serve(changes);
    await connected.bed.run(["organization", "check", "northwind"]);
  }

  it("says which server has a newer version, and what it breaks", async () => {
    await expect(
      connected.bed.run(["organization", "updates"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: [
        '"Northwind": 9.9.9, 9.10.0 is out. https://example.com/9.10.0',
        "It breaks:",
        "  9.10.0: the address of the server changes",
      ].join("\n"),
    });
  });

  it("points at the guide when the server cannot update itself", async () => {
    await expect(
      connected.bed.run(["organization", "update", "northwind", "--yes"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("docs/self-hosting.md"),
    });
  });

  it("asks to try again when the server does not say how it updates", async () => {
    await serve({
      ...ABLE,
      serverUpdate: { way: "compose", migrating: true },
    });
    await expect(
      connected.bed.run(["organization", "update", "northwind", "--yes"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("Try again in a moment"),
    });
  });

  it("has the server update itself, and follows it", async () => {
    await serve(ABLE);
    await expect(
      connected.bed.run(["organization", "update", "northwind", "--yes"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("updates to 9.10.0"),
    });
    await expect(
      connected.bed.run(["organization", "updates"]),
    ).resolves.toMatchObject({
      out: '"Northwind": from 9.9.9 to 9.10.0, updating.',
    });
  });

  it("asks the person before an agent updates it, with what breaks and the backup", async () => {
    await serve(ABLE);
    const { bed } = connected;
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Update",
      orgId: await attachedOrgIdOf(bed),
    });
    await expect(
      bed.run(["organization", "update", "northwind"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3, out: "" });
    expect(bed.questions.open()).toMatchObject([
      {
        cannotUndo: true,
        details: [
          expect.stringMatching(
            /From 9\.9\.9 to 9\.10\.0[\s\S]*backup[\s\S]*the address of the server changes/u,
          ),
        ],
      },
    ]);
  });
});
