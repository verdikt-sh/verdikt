import {
  SYNC_OUTBOX_IMPLEMENTATIONS,
  type SyncOutboxBed,
} from "@repo/core/test-utils/sync-outbox-implementations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORGANISATION = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-000000000002",
};
const OTHER_ORG_ID = "0193f5a0-7c1e-7a00-8000-0000000000ff";

function idsOf(rows: readonly { id: string }[]): string[] {
  return rows.map(({ id }) => id);
}

describe.each(SYNC_OUTBOX_IMPLEMENTATIONS)(
  "SyncOutbox, on $name",
  ({ queues, writableWhenClosed, uploads, boot }) => {
    let bed: SyncOutboxBed;

    beforeEach(async () => {
      bed = await boot();
    });

    afterEach(async () => {
      await bed.close();
    });

    async function queued(
      orgId: string,
      limit = 10,
    ): Promise<{ id: string; revision: number }[]> {
      const entries = await bed.outbox.outboxPage(orgId, limit);
      return entries.map(({ args, revision }) => ({ id: args.id, revision }));
    }

    async function opened(): Promise<void> {
      await bed.attach(ORGANISATION);
      await bed.outbox.open(ORGANISATION.orgId);
    }

    it.runIf(queues)(
      "queues what is written while it is open, for its organisation alone, and keeps it once closed",
      async () => {
        await opened();
        const first = await bed.write(1);
        const second = await bed.write(2);

        await bed.outbox.close(ORGANISATION.orgId);

        await expect(bed.outbox.waiting(ORGANISATION.orgId)).resolves.toBe(2);
        await expect(bed.outbox.waiting(OTHER_ORG_ID)).resolves.toBe(0);
        expect(idsOf(await queued(ORGANISATION.orgId))).toEqual([
          first,
          second,
        ]);
        await expect(queued(OTHER_ORG_ID)).resolves.toEqual([]);
      },
    );

    it.runIf(queues && writableWhenClosed)(
      "queues nothing written once it is closed",
      async () => {
        await opened();
        const first = await bed.write(1);

        await bed.outbox.close(ORGANISATION.orgId);
        await bed.write(2);

        expect(idsOf(await queued(ORGANISATION.orgId))).toEqual([first]);
      },
    );

    it.runIf(queues)(
      "hands out its queue by pages, in the order the rows changed",
      async () => {
        await opened();
        const first = await bed.write(1);
        const second = await bed.write(2);
        await bed.write(3);

        expect(idsOf(await queued(ORGANISATION.orgId, 2))).toEqual([
          first,
          second,
        ]);
      },
    );

    it.runIf(queues)(
      "acknowledges an entry only at the revision that was sent",
      async () => {
        await opened();
        await bed.write(1);
        const [entry] = await queued(ORGANISATION.orgId);
        if (entry === undefined) {
          throw new Error("nothing was queued");
        }

        await bed.outbox.acknowledge(ORGANISATION.orgId, []);
        await bed.outbox.acknowledge(ORGANISATION.orgId, [
          { id: entry.id, revision: entry.revision + 1 },
        ]);
        await expect(queued(ORGANISATION.orgId)).resolves.toEqual([entry]);

        await bed.outbox.acknowledge(ORGANISATION.orgId, [entry]);
        await expect(queued(ORGANISATION.orgId)).resolves.toEqual([]);
        await expect(bed.outbox.waiting(ORGANISATION.orgId)).resolves.toBe(0);
      },
    );

    it.runIf(queues)(
      "drops the entries it is told, whatever their revision",
      async () => {
        await opened();
        const first = await bed.write(1);
        const second = await bed.write(2);

        await bed.outbox.drop(ORGANISATION.orgId, []);
        await bed.outbox.drop(OTHER_ORG_ID, [first]);
        await bed.outbox.drop(ORGANISATION.orgId, [first]);

        expect(idsOf(await queued(ORGANISATION.orgId))).toEqual([second]);
      },
    );

    it.runIf(!queues)("has nothing queued", async () => {
      await opened();
      await bed.write(1);

      await expect(bed.outbox.waiting(ORGANISATION.orgId)).resolves.toBe(0);
      await expect(queued(ORGANISATION.orgId)).resolves.toEqual([]);
    });

    it.runIf(uploads)(
      "uploads the rows of its organisation by pages, in the order they changed, from where the last page ended",
      async () => {
        await bed.attach(ORGANISATION);
        const first = await bed.write(1);
        const second = await bed.write(2);
        const third = await bed.write(3);
        const scope = { orgId: ORGANISATION.orgId, since: null };

        const page = await bed.outbox.uploadPage({
          ...scope,
          after: null,
          limit: 2,
        });
        const last = page.at(-1);
        const next =
          last === undefined
            ? []
            : await bed.outbox.uploadPage({
                ...scope,
                after: { updatedAt: new Date(last.updatedAt), id: last.id },
                limit: 2,
              });

        expect(idsOf(page)).toEqual([first, second]);
        expect(idsOf(next)).toEqual([third]);
        await expect(bed.outbox.uploadCount(scope)).resolves.toBe(3);
        await expect(
          bed.outbox.uploadPage({
            orgId: OTHER_ORG_ID,
            since: null,
            after: null,
            limit: 10,
          }),
        ).resolves.toEqual([]);
      },
    );

    it.runIf(!uploads)("has nothing to upload", async () => {
      await bed.attach(ORGANISATION);
      await bed.write(1);
      const scope = { orgId: ORGANISATION.orgId, since: null };

      await expect(
        bed.outbox.uploadPage({ ...scope, after: null, limit: 10 }),
      ).resolves.toEqual([]);
      await expect(bed.outbox.uploadCount(scope)).resolves.toBe(0);
    });
  },
);
