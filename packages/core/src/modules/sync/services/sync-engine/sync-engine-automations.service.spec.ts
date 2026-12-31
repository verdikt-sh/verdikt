import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import { ServerOtherMemberException } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncUploadPhase } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import {
  giveSyncedAutomationATool,
  nameOfSyncedAutomation,
  removeSyncedAutomation,
  renameSyncedAutomation,
  startOfSyncedAutomation,
  writeSyncedAutomation,
} from "@repo/core/test-utils/automation-copy-testing";
import { TOOL_START } from "@repo/core/test-utils/automation-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import { seeServerFeatures } from "@repo/core/test-utils/server-testing";
import {
  bootSyncDelivery,
  CONTOSO_ID,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REPORT = 7;
const UNTOUCHED = 8;
const FEATURES = ["automations"];

describe("SyncEngineService, an automation changed while signed out", () => {
  let bed: SyncDeliveryBed;
  let writer: WriteIdentity;

  beforeEach(async () => {
    await open(FEATURES);
  });

  afterEach(async () => {
    await bed.close();
  });

  async function open(features: readonly string[]): Promise<void> {
    bed = await bootSyncDelivery({ restarts: true, features });
    writer = await bed.connect();
    await bed.server.check(bed.orgId);
    for (const index of [REPORT, UNTOUCHED]) {
      await writeSyncedAutomation({ bed: bed.core, index, writer });
    }
    await synced();
    bed.tick(1000);
  }

  async function synced(): Promise<void> {
    await bed.settle();
    await bed.server.check(bed.orgId);
    await bed.settle();
  }

  async function signIn(): Promise<void> {
    bed.tick(1000);
    await bed.connect();
    await synced();
  }

  function rename(): Promise<void> {
    bed.tick(1000);
    return renameSyncedAutomation({ bed: bed.core, index: REPORT, writer });
  }

  function onServer(index: number): Readonly<Record<string, unknown>> {
    const row = bed
      .rowsOnServer("automation_copy")
      .find(({ id }) => id === documentTaskId(index));
    if (row === undefined) {
      throw new Error(`no automation at ${String(index)} on the server`);
    }
    return row;
  }

  function changeOnAnotherDevice(
    index: number,
    { name, ahead = 0 }: { name: string; ahead?: number },
  ): void {
    const { owner: _owner, id, ...args } = onServer(index);
    const updatedAt = new Date(bed.core.clock.now().getTime() + ahead);
    bed.writeOnAnotherDevice([
      {
        name: "automation.save",
        args: {
          ...args,
          id: String(id),
          name,
          updatedAt: updatedAt.toISOString(),
        },
      },
    ]);
  }

  async function names(index = REPORT): Promise<{
    device: string | null;
    server: unknown;
  }> {
    return {
      device: await nameOfSyncedAutomation({ bed: bed.core, index }),
      server: onServer(index).name,
    };
  }

  function savesSent(index: number): number {
    return bed.pushes
      .flatMap(({ mutations }) => mutations)
      .filter(({ args }) => args.id === documentTaskId(index)).length;
  }

  const MINE = {
    device: "Client report again",
    server: "Client report again",
  };

  it("keeps the change and sends it, over an older change of another device", async () => {
    await bed.endSession();
    bed.tick(1000);
    changeOnAnotherDevice(REPORT, { name: "Theirs" });
    await rename();

    await signIn();

    await expect(names()).resolves.toEqual(MINE);
  });

  it("keeps the change over the one this device had sent and not pulled back", async () => {
    bed.pullThrough({ page: 500, reaches: () => false });
    await rename();
    await bed.settle();
    await bed.endSession();
    await rename();
    bed.pullThrough(null);

    await signIn();

    await expect(names()).resolves.toEqual({
      device: "Client report again again",
      server: "Client report again again",
    });
  });

  it("keeps the change over a newer one of another device, since the last to reach the server wins (ADR-0293)", async () => {
    await bed.endSession();
    await rename();
    bed.tick(1000);
    changeOnAnotherDevice(REPORT, { name: "Theirs, later" });

    await signIn();

    await expect(names()).resolves.toEqual(MINE);
  });

  it("sends a removal, over a change of another device", async () => {
    await bed.endSession();
    bed.tick(1000);
    changeOnAnotherDevice(REPORT, { name: "Theirs" });
    bed.tick(1000);
    await removeSyncedAutomation({ bed: bed.core, index: REPORT, writer });

    await signIn();

    expect(onServer(REPORT).deletedAt).not.toBeNull();
  });

  it("does not send an automation nobody changed here, even received from a device whose clock is ahead", async () => {
    changeOnAnotherDevice(UNTOUCHED, { name: "Ahead", ahead: 3_600_000 });
    await synced();
    const before = savesSent(UNTOUCHED);
    await bed.endSession();
    await rename();
    changeOnAnotherDevice(UNTOUCHED, { name: "Newest", ahead: 7_200_000 });

    await signIn();

    expect(savesSent(UNTOUCHED)).toBe(before);
    await expect(names(UNTOUCHED)).resolves.toEqual({
      device: "Newest",
      server: "Newest",
    });
  });

  it("sends the change once", async () => {
    const before = savesSent(REPORT);
    await bed.endSession();
    await rename();

    await signIn();

    expect(savesSent(REPORT)).toBe(before + 1);
  });

  it.each<SyncUploadPhase>(["tasks", "displayed", "activities", "automations"])(
    "keeps the change through a quit before its first push, with the upload at %s",
    async (phase) => {
      await bed.endSession();
      bed.tick(1000);
      changeOnAnotherDevice(REPORT, { name: "Theirs" });
      await rename();
      bed.outOfReach.add(bed.orgId);
      await bed.connect();
      const organisations = bed.core.module.get<
        symbol,
        SyncOrganisationRepositoryPort
      >(SYNC_ORGANISATION_REPOSITORY, { strict: false });
      const attached = await organisations.findAttachedTo(bed.orgId);
      if (attached === null) {
        throw new Error("the organisation is not attached");
      }
      attached.pageUploaded({
        position: { phase, after: null },
        lastMutationId: attached.lastMutationId,
        sent: { tasks: 0, documents: 0 },
        at: bed.core.clock.now(),
      });
      await organisations.save(attached);
      await bed.restart();
      bed.outOfReach.clear();

      await synced();

      await expect(names()).resolves.toEqual(MINE);
    },
  );

  it("keeps the change when the attach stops before it is written", async () => {
    await bed.endSession();
    bed.tick(1000);
    changeOnAnotherDevice(REPORT, { name: "Theirs" });
    await rename();
    vi.spyOn(
      bed.core.module.get(SyncOutboxesService),
      "totals",
    ).mockRejectedValue(new Error("the app quit"));
    await bed.connect();
    await bed.restart();

    await synced();

    await expect(names()).resolves.toEqual(MINE);
  });

  it("sends nothing of it to another organisation, nor when another member is refused, and sends it once its member is back", async () => {
    await bed.endSession();
    await rename();
    const before = bed.pushes.length;

    await expect(bed.signInAsAnotherMember()).rejects.toThrow(
      ServerOtherMemberException,
    );
    await bed.connectToContoso();
    await bed.server.check(CONTOSO_ID);
    await bed.settle();

    expect(
      bed.pushes.slice(before).flatMap(({ mutations }) => mutations),
    ).toEqual([]);

    await signIn();

    await expect(names()).resolves.toEqual(MINE);
  });

  it("holds the change while the server does not take automations, and sends it once it does", async () => {
    await bed.close();
    await open([]);
    expect(bed.rowsOnServer("automation_copy")).toEqual([]);
    await bed.endSession();
    await rename();
    await signIn();
    expect(bed.rowsOnServer("automation_copy")).toEqual([]);

    seeServerFeatures(bed.core.module, {
      orgId: bed.orgId,
      features: FEATURES,
    });
    await synced();

    await expect(names()).resolves.toEqual(MINE);
  });

  it("holds what starts it while the server keeps no trigger, through a pull of an older change, and sends it once it does", async () => {
    await giveSyncedAutomationATool({ bed: bed.core, index: REPORT, writer });
    changeOnAnotherDevice(REPORT, { name: "Theirs" });
    changeOnAnotherDevice(UNTOUCHED, { name: "Theirs too" });
    await synced();
    await expect(names()).resolves.toEqual({
      device: "Client report",
      server: "Theirs",
    });
    await expect(names(UNTOUCHED)).resolves.toMatchObject({
      device: "Theirs too",
    });
    await expect(
      startOfSyncedAutomation({ bed: bed.core, index: REPORT }),
    ).resolves.toEqual(TOOL_START);

    seeServerFeatures(bed.core.module, {
      orgId: bed.orgId,
      features: [...FEATURES, "automation-triggers"],
    });
    await synced();

    expect(onServer(REPORT)).toMatchObject({
      name: "Client report",
      trigger: TOOL_START,
    });
  });
});
