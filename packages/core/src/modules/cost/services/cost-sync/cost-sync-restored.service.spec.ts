import type { DynamicModule } from "@nestjs/common";
import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import {
  COST_DB,
  type CostDb,
} from "@repo/core/modules/cost/database/cost.tables";
import { COSTS_SENT_EVERY_MS } from "@repo/core/modules/cost/services/cost-sync/cost-sync.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import { saveCosts } from "@repo/core/test-utils/cost-testing";
import { documentTaskId } from "@repo/core/test-utils/document-testing";
import { costsOnServerOf } from "@repo/core/test-utils/server-testing";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SOON = 5000;
const COSTS: DynamicModule = { module: CoreCostModule };

describe("the costs of a server restored from a backup, when the app quits early", () => {
  let bed: SyncDeliveryBed;
  let member: WriteIdentity;
  let sent: string[];
  let costsOnServer: ReturnType<typeof costsOnServerOf>;

  beforeEach(async () => {
    bed = await bootSyncDelivery({
      restarts: true,
      features: ["costs"],
      imports: [COSTS],
    });
    sent = [];
    costsOnServer = costsOnServerOf(bed.core.module);
    const append = costsOnServer.append.bind(costsOnServer);
    costsOnServer.append = (session, costs) => {
      sent.push(...costs.slots.map(({ taskId }) => taskId));
      return append(session, costs);
    };
    member = await bed.connect();
    await bed.createTask(1, "Fix");
    await synced();
  });

  afterEach(async () => {
    await bed.close();
  });

  async function synced(): Promise<void> {
    bed.tick(COSTS_SENT_EVERY_MS);
    await bed.server.check(bed.orgId);
    await bed.settle();
  }

  async function sends(slots: number): Promise<void> {
    await vi.waitFor(async () => {
      await synced();
      expect(sent).toHaveLength(slots);
      await expect(waiting()).resolves.toBe(0);
    }, SOON);
  }

  async function waiting(): Promise<number> {
    const rows = await bed.core.module
      .get<symbol, CostDb>(COST_DB, { strict: false })
      .selectFrom("cost_slot_outbox")
      .select("place_id")
      .execute();
    return rows.length;
  }

  async function costsLostByARestore(): Promise<void> {
    const restore = bed.backUpServer();
    await saveCosts(bed.core.module, [
      {
        id: "a",
        usd: 2,
        place: {
          owner: { orgId: member.orgId, memberId: member.owner },
          taskId: documentTaskId(1),
          sessionId: "session",
        },
      },
    ]);
    await bed.rename(1, "Renamed");
    await sends(1);
    restore();
    costsOnServer.loseAll();
    sent = [];
  }

  async function noticedWithNoVersionHeard(): Promise<void> {
    await bed.restart();
    await bed.settle();
    expect(bed.onServer().map(({ text }) => text)).toEqual(["Renamed"]);
    expect(sent).toEqual([]);
  }

  it("sends them again at the next launch, and only once", async () => {
    await costsLostByARestore();
    await noticedWithNoVersionHeard();
    await bed.restart();

    await sends(1);

    await bed.restart();
    await synced();
    await synced();
    expect(sent).toHaveLength(1);
  });

  it("sends them again once the member signs back in", async () => {
    await costsLostByARestore();
    await noticedWithNoVersionHeard();
    await bed.endSession();
    bed.tick(1000);
    await bed.connect();

    await sends(1);
    expect(sent).toEqual([documentTaskId(1)]);
  });

  it("sends them once when the clock went back meanwhile", async () => {
    await costsLostByARestore();
    await noticedWithNoVersionHeard();
    bed.tick(-60_000);
    await bed.restart();
    await sends(1);

    await bed.restart();
    await synced();

    expect(sent).toHaveLength(1);
  });

  it("sends them once when the clock went back before the restore was noticed", async () => {
    await costsLostByARestore();
    bed.tick(-86_400_000);
    await noticedWithNoVersionHeard();
    await bed.restart();
    await sends(1);

    await bed.restart();
    await synced();

    expect(sent).toHaveLength(1);
  });

  it("sends nothing again at a launch with no restore", async () => {
    await costsLostByARestore();
    await noticedWithNoVersionHeard();
    await sends(1);
    sent = [];

    await bed.restart();
    await synced();
    await bed.restart();
    await synced();

    expect(sent).toEqual([]);
  });
});
