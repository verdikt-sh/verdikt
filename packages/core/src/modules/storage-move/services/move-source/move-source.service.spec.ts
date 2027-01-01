import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { ConversationCameBackEvent } from "@repo/core/modules/session/domain/session/conversation-came-back.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { measuredBytesOf } from "@repo/core/test-utils/device-storage-testing";
import {
  CONNECTED_ORGANISATION_ID,
  signedOutOrganisationsOf,
} from "@repo/core/test-utils/server-testing";
import { SIDE_SESSION } from "@repo/core/test-utils/side-files-testing";
import {
  bootStorageMoves,
  type StorageMoveBed,
} from "@repo/core/test-utils/storage-move-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("MoveSourceService, for a session that is only on its server", () => {
  let directory: string;
  let bed: StorageMoveBed;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), "verdikt-gone-")));
    bed = await bootStorageMoves(directory);
    await bed.side.converse();
    await bed.side.kept();
    await bed.archive();
    await bed.choose({ type: "device", settings: { removeAgentFiles: true } });
    await bed.moveAfter(0);
    await bed.pass({ days: 7.1 });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.side.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function asks(): Promise<void> {
    await bed.side.uploads.server
      .check(CONNECTED_ORGANISATION_ID)
      .catch(() => null);
  }

  it("says that it comes back from there, even while the server cannot be reached", async () => {
    expect(await bed.comesBack()).toBe("server");

    await bed.side.uploads.script({ answers: "unreachable" });
    await asks();

    expect(await bed.comesBack()).toBe("server");
    expect(await bed.onlyThere(null)).toEqual([]);
  });

  it.each([
    ["the member was removed", { session: "revoked" as const }],
    [
      "another organization answers in the place of the deleted one",
      { organisationId: "0190a3c2-7b1e-7c00-9000-00000000beef" },
    ],
  ])("no longer says so once %s", async (_case, answer) => {
    await bed.side.uploads.script(answer);
    await asks();

    expect(await bed.comesBack()).toBe("no");
    expect(await bed.onlyThere(null)).toEqual([SIDE_SESSION]);
    await expect(bed.bringBack()).resolves.not.toBe("back");
    expect((await bed.row())?.state).toBe("moved");
  });

  it.each([
    { answer: { session: "revoked" as const }, reason: "signed-out" },
    { answer: { answers: "unreachable" as const }, reason: "unreachable" },
  ])(
    "says that it stays there for being $reason",
    async ({ answer, reason }) => {
      await bed.side.uploads.script(answer);
      await asks();

      await expect(bed.broughtBackFromScreen()).resolves.toMatchObject({
        count: 0,
        stayed: [{ ref: { id: SIDE_SESSION }, reason }],
      });
    },
  );

  it("names the organization signed out of, and says at once that this changed", async () => {
    const changed = vi.spyOn(bed.module.get(DeviceStorageService), "changed");
    expect(await signedOutOrganisationsOf(bed.module)).toEqual([]);

    await bed.side.uploads.script({ session: "revoked" });
    await asks();

    expect(await signedOutOrganisationsOf(bed.module)).toEqual([
      expect.objectContaining({ orgId: CONNECTED_ORGANISATION_ID }),
    ]);
    expect(changed).toHaveBeenCalledWith("moves");

    await bed.backInReach();
    const pass = Promise.withResolvers<null>();
    vi.spyOn(bed.module.get(DeviceStorageService), "choices").mockReturnValue(
      pass.promise,
    );
    changed.mockClear();
    await bed.side.uploads.connect("alex@northwind.dev");

    expect(changed).toHaveBeenCalledWith("moves");
    expect(await signedOutOrganisationsOf(bed.module)).toEqual([]);
    pass.resolve(null);
  });

  it("tells who reads its costs that it came back", async () => {
    const session = bed.module.get(SessionService);
    const { conversationId } = bed.side;
    expect(
      await session.kept.movedAmong([conversationId, "cleared-before"]),
    ).toEqual(new Set([conversationId]));
    const publish = vi.spyOn(bed.module.get(EventBus), "publish");

    await expect(bed.bringBack()).resolves.toBe("back");

    expect(publish.mock.calls.flat()).toContainEqual(
      expect.objectContaining({ sessionId: SIDE_SESSION }),
    );
    expect(
      publish.mock.calls
        .flat()
        .some((event) => event instanceof ConversationCameBackEvent),
    ).toBe(true);
    expect(await session.kept.movedAmong([conversationId])).toEqual(new Set());
  });

  it("lists and counts it here again once it was opened", async () => {
    const bytes = () => measuredBytesOf(bed.module, "conversations");
    expect(await bed.comesBack()).toBe("server");
    expect(await bytes()).toBe(0);

    await expect(bed.bringBack()).resolves.toBe("back");

    expect(await bed.comesBack()).toBeNull();
    await expect.poll(bytes).toBeGreaterThan(0);
  });

  it("holds it for the member who sent it: another one must leave it behind to sign in", async () => {
    const { uploads } = bed.side;
    await uploads.script({ session: "revoked" });
    await asks();
    await bed.backInReach();

    await expect(uploads.connect("sam@northwind.dev")).rejects.toMatchObject({
      code: "SERVER.OTHER_MEMBER",
    });
    await expect(bed.leave(false)).rejects.toMatchObject({
      code: "SYNC.ONLY_ON_SERVER",
    });

    await uploads.connect("alex@northwind.dev");
    expect(await bed.comesBack()).toBe("server");
    await expect(bed.bringBack()).resolves.toBe("back");
    expect(await bed.hasFile()).toBe(true);
  });

  it("forgets it once the user left it behind, and another member signs in", async () => {
    await bed.side.uploads.script({ session: "revoked" });
    await asks();
    await bed.leave(true);
    await bed.backInReach();
    await bed.side.uploads.connect("sam@northwind.dev");

    expect(await bed.comesBack()).toBeNull();
    expect(await bed.onlyThere()).toEqual([]);
  });
});
