import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { SyncMoveService } from "@repo/core/modules/sync/services/sync-move/sync-move.service";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import {
  bootOrganisations,
  NORTHWIND_ID,
  type OrganisationBed,
  type OrganisationTables,
  organisationTables,
  pushedRows,
} from "@repo/core/test-utils/organisation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("SyncLeaveService, without a session and offline", () => {
  let bed: OrganisationBed;
  let tasks: OrganisationTables["tasks"];
  let sync: OrganisationTables["sync"];

  beforeEach(async () => {
    bed = await bootOrganisations();
    ({ tasks, sync } = organisationTables(bed));
  });

  afterEach(async () => {
    await bed.close();
  });

  async function heldWithoutSessionOffline(): Promise<void> {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.connect();
    await bed.module.get(SyncMoveService).move({
      taskId: documentTaskId(1),
      orgId: NORTHWIND_ID,
    });
    await vi.waitFor(() => {
      expect(
        pushedRows(bed.pushed, { orgId: NORTHWIND_ID, name: "task.save" }),
      ).toEqual([documentTaskId(1)]);
    });
    await bed.goOffline();
    await bed.server.disconnect(NORTHWIND_ID);
  }

  it("removes an organisation this Mac holds with no session and no network", async () => {
    await heldWithoutSessionOffline();
    await expect(bed.server.connection(NORTHWIND_ID)).resolves.toBeNull();
    await expect(
      tasks
        .selectFrom("task")
        .select("org_id")
        .where("id", "=", documentTaskId(1))
        .executeTakeFirst(),
    ).resolves.toEqual({ org_id: NORTHWIND_ID });

    await bed.module
      .get(SyncLeaveService)
      .disconnect(NORTHWIND_ID, { leavesBehind: false });

    const { orgId, owner } = await bed.personal();
    await expect(
      tasks
        .selectFrom("task")
        .select(["org_id", "owner"])
        .where("id", "=", documentTaskId(1))
        .executeTakeFirst(),
    ).resolves.toEqual({ org_id: orgId, owner });
    await expect(
      sync
        .selectFrom("sync_organisation")
        .select("org_id")
        .where("org_id", "=", NORTHWIND_ID)
        .execute(),
    ).resolves.toEqual([]);
    await expect(
      bed.preferences.get("currentOrganisation"),
    ).resolves.toBeNull();
  });
});
