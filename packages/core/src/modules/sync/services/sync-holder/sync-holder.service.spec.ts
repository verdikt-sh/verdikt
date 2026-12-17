import { ServerOtherMemberException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { SyncHolderService } from "@repo/core/modules/sync/services/sync-holder/sync-holder.service";
import {
  bootOrganisations,
  NORTHWIND_ID,
  type OrganisationBed,
  type OrganisationTables,
  organisationTables,
} from "@repo/core/test-utils/organisation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const AT = new Date("2026-11-14T10:00:00.000Z");
const CONTOSO_ID = "0193f5a0-7c1e-7a00-8000-000000000002";

describe("SyncHolderService", () => {
  let bed: OrganisationBed;
  let sync: OrganisationTables["sync"];
  let holders: SyncHolderService;

  beforeEach(async () => {
    bed = await bootOrganisations();
    ({ sync } = organisationTables(bed));
    holders = bed.module.get(SyncHolderService);
  });

  afterEach(async () => {
    await bed.close();
  });

  async function syncRow(
    owner: string,
    { orgId = NORTHWIND_ID, leavingAt = null as Date | null } = {},
  ): Promise<void> {
    await sync
      .insertInto("sync_organisation")
      .values({
        org_id: orgId,
        owner,
        client_id: `0193f5a0-7c1e-7a00-8000-0000000000${owner}`,
        attached: false,
        stage: "live",
        last_mutation_id: 0,
        cursor: 0,
        detached_at: AT,
        leaving_at: leavingAt,
        created_at: AT,
        updated_at: AT,
      })
      .execute();
  }

  it("names each member whose work this device keeps in the organisation, once", async () => {
    await syncRow("a1");
    await syncRow("b2");
    await syncRow("c3", { orgId: CONTOSO_ID });

    await expect(holders.holdersOf(NORTHWIND_ID)).resolves.toEqual(
      expect.arrayContaining(["a1", "b2"]),
    );
    await expect(holders.holdersOf(NORTHWIND_ID)).resolves.toHaveLength(2);
  });

  it("leaves out a member whose work is being removed", async () => {
    await syncRow("a1", { leavingAt: AT });

    await expect(holders.holdersOf(NORTHWIND_ID)).resolves.toEqual([]);
  });

  it("names no one in an organisation this device never held", async () => {
    await expect(holders.holdersOf(CONTOSO_ID)).resolves.toEqual([]);
  });

  it("names the member who connected", async () => {
    const { owner } = await bed.connect();

    await expect(holders.holdersOf(NORTHWIND_ID)).resolves.toEqual([owner]);
  });

  it("answers the server for the Holders from the start, so another member is refused", async () => {
    await syncRow("a1");

    await expect(bed.connect()).rejects.toThrow(ServerOtherMemberException);
  });
});
