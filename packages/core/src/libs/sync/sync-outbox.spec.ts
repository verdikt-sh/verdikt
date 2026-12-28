import type { SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import {
  SYNC_OUTBOX_IMPLEMENTATIONS,
  type SyncOutboxBed,
} from "@repo/core/test-utils/sync-outbox-implementations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ORGANISATION = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-000000000002",
};
const OTHER_ORGANISATION = {
  orgId: "0193f5a0-7c1e-7a00-8000-0000000000ff",
  owner: ORGANISATION.owner,
};
const OTHER_MEMBER = {
  orgId: ORGANISATION.orgId,
  owner: "0193f5a0-7c1e-7a00-8000-000000000003",
};

function idsOf(rows: readonly { id: string }[]): string[] {
  return rows.map(({ id }) => id);
}

describe.each(SYNC_OUTBOX_IMPLEMENTATIONS)(
  "SyncOutbox, on $name",
  ({ queues, writableWhenClosed, uploads, byMember, boot }) => {
    let bed: SyncOutboxBed;

    beforeEach(async () => {
      bed = await boot();
    });

    afterEach(async () => {
      await bed.close();
    });

    async function queued(
      writer: SyncWriter,
      limit = 10,
    ): Promise<{ id: string; revision: number }[]> {
      const entries = await bed.outbox.outboxPage(writer, limit);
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

        await expect(bed.outbox.waiting(ORGANISATION)).resolves.toBe(2);
        await expect(bed.outbox.waiting(OTHER_ORGANISATION)).resolves.toBe(0);
        expect(idsOf(await queued(ORGANISATION))).toEqual([first, second]);
        await expect(queued(OTHER_ORGANISATION)).resolves.toEqual([]);
      },
    );

    it.runIf(queues && writableWhenClosed)(
      "queues nothing written once it is closed",
      async () => {
        await opened();
        const first = await bed.write(1);

        await bed.outbox.close(ORGANISATION.orgId);
        await bed.write(2);

        expect(idsOf(await queued(ORGANISATION))).toEqual([first]);
      },
    );

    it.runIf(queues)(
      "hands out its queue by pages, in the order the rows changed",
      async () => {
        await opened();
        const first = await bed.write(1);
        const second = await bed.write(2);
        await bed.write(3);

        expect(idsOf(await queued(ORGANISATION, 2))).toEqual([first, second]);
      },
    );

    it.runIf(queues)(
      "acknowledges an entry only at the revision that was sent",
      async () => {
        await opened();
        await bed.write(1);
        const [entry] = await queued(ORGANISATION);
        if (entry === undefined) {
          throw new Error("nothing was queued");
        }

        await bed.outbox.acknowledge(ORGANISATION, []);
        await bed.outbox.acknowledge(ORGANISATION, [
          { id: entry.id, revision: entry.revision + 1 },
        ]);
        await expect(queued(ORGANISATION)).resolves.toEqual([entry]);

        await bed.outbox.acknowledge(ORGANISATION, [entry]);
        await expect(queued(ORGANISATION)).resolves.toEqual([]);
        await expect(bed.outbox.waiting(ORGANISATION)).resolves.toBe(0);
      },
    );

    it.runIf(queues)(
      "drops the entries it is told, whatever their revision",
      async () => {
        await opened();
        const first = await bed.write(1);
        const second = await bed.write(2);

        await bed.outbox.drop(ORGANISATION, []);
        await bed.outbox.drop(OTHER_ORGANISATION, [first]);
        await bed.outbox.drop(ORGANISATION, [first]);

        expect(idsOf(await queued(ORGANISATION))).toEqual([second]);
      },
    );

    it.runIf(queues)(
      "hands out only the entries it is asked for by id",
      async () => {
        await opened();
        await bed.write(1);
        const second = await bed.write(2);

        const asked = await bed.outbox.outboxPage(
          { ...ORGANISATION, ids: [second] },
          10,
        );
        const none = await bed.outbox.outboxPage(
          { ...ORGANISATION, ids: [] },
          10,
        );

        expect(idsOf(asked.map(({ args }) => args))).toEqual([second]);
        expect(none).toEqual([]);
      },
    );

    it.runIf(queues && uploads)(
      "queues again a row it no longer holds, and leaves one it holds at its revision",
      async () => {
        await opened();
        const first = await bed.write(1);
        const second = await bed.write(2);
        const held = (await queued(ORGANISATION)).find(
          ({ id }) => id === second,
        );
        await bed.outbox.drop(ORGANISATION, [first]);

        await bed.outbox.requeue(ORGANISATION, []);
        await bed.outbox.requeue(OTHER_ORGANISATION, [first]);
        expect(idsOf(await queued(ORGANISATION))).toEqual([second]);
        await bed.outbox.requeue(ORGANISATION, [first, second]);

        const entries = await queued(ORGANISATION);
        expect(idsOf(entries)).toEqual([first, second]);
        expect(entries[1]).toEqual(held);
      },
    );

    async function writtenByTwoMembers(): Promise<{
      mine: string;
      theirs: string;
    }> {
      await opened();
      await bed.attach(OTHER_MEMBER);
      const theirs = await bed.write(1);
      await bed.attach(ORGANISATION);
      const mine = await bed.write(2);
      return { mine, theirs };
    }

    it.runIf(queues && byMember)(
      "hands out, counts, acknowledges and drops only the entries of the member it is asked for, and leaves another member's in place",
      async () => {
        const { mine, theirs } = await writtenByTwoMembers();
        const [their] = await queued(OTHER_MEMBER);
        if (their === undefined) {
          throw new Error("nothing was queued for the other member");
        }

        await expect(bed.outbox.waiting(ORGANISATION)).resolves.toBe(1);
        expect(idsOf(await queued(ORGANISATION))).toEqual([mine]);
        await bed.outbox.acknowledge(ORGANISATION, [their]);
        await bed.outbox.drop(ORGANISATION, [theirs]);

        await expect(queued(OTHER_MEMBER)).resolves.toEqual([their]);
        await expect(bed.outbox.waiting(OTHER_MEMBER)).resolves.toBe(1);
      },
    );

    it.runIf(queues && !byMember)(
      "hands out and counts the entries of every member, since it records no member",
      async () => {
        const { mine, theirs } = await writtenByTwoMembers();

        await expect(bed.outbox.waiting(ORGANISATION)).resolves.toBe(2);
        await expect(bed.outbox.waiting(OTHER_MEMBER)).resolves.toBe(2);
        expect(idsOf(await queued(ORGANISATION)).toSorted()).toEqual(
          [mine, theirs].toSorted(),
        );
      },
    );

    it.runIf(uploads && byMember)(
      "uploads only the rows of the member it is asked for",
      async () => {
        const { mine } = await writtenByTwoMembers();
        const scope = { ...ORGANISATION, since: null };

        const page = await bed.outbox.uploadPage({
          ...scope,
          after: null,
          limit: 10,
        });

        expect(idsOf(page)).toEqual([mine]);
        await expect(bed.outbox.uploadCount(scope)).resolves.toBe(1);
      },
    );

    it.runIf(!queues)("has nothing queued", async () => {
      await opened();
      await bed.write(1);

      await expect(bed.outbox.waiting(ORGANISATION)).resolves.toBe(0);
      await expect(queued(ORGANISATION)).resolves.toEqual([]);
    });

    it.runIf(uploads)(
      "uploads the rows of its organisation by pages, in the order they changed, from where the last page ended",
      async () => {
        await bed.attach(ORGANISATION);
        const first = await bed.write(1);
        const second = await bed.write(2);
        const third = await bed.write(3);
        const scope = { ...ORGANISATION, since: null };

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
            ...OTHER_ORGANISATION,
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
      const scope = { ...ORGANISATION, since: null };

      await expect(
        bed.outbox.uploadPage({ ...scope, after: null, limit: 10 }),
      ).resolves.toEqual([]);
      await expect(bed.outbox.uploadCount(scope)).resolves.toBe(0);
    });
  },
);
