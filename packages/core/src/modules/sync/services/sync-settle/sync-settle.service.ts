import { Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  deletesRow,
  type SyncOutboxEntry,
  type SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import type { SyncTable } from "@repo/core/libs/sync/sync-table";
import type { SyncChange } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { SYNCED_KINDS } from "@repo/core/modules/sync/domain/synced-kind/synced-kind.catalog";
import {
  isIgnored,
  UNSENT_RULES,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-rules.catalog";
import type { UnsentWriteAggregate } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import type { SyncedName } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import {
  sentKeyOf,
  SyncUnsentService,
} from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { SYNC_MUTATION_NAMES } from "@repo/server-contract/sync.contract";

const DATED_KINDS = Object.values(SYNC_MUTATION_NAMES)
  .map((name) => ({ name, ...SYNCED_KINDS[name] }))
  .filter(({ dated }) => dated);

function keyOf(table: SyncTable, id: string): string {
  return `${table}:${id}`;
}

function dateOf(value: unknown): number {
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}

function versionOf({ args, revision }: SyncOutboxEntry): string {
  return `${args.id}:${String(revision)}`;
}

function byName(
  unsent: readonly UnsentWriteAggregate[],
): Map<SyncedName, UnsentWriteAggregate[]> {
  return Map.groupBy(unsent, ({ name }) => name);
}

export interface ReceivedWrites {
  name: SyncedName;
  entries: readonly SyncOutboxEntry[];
}

@Injectable()
export class SyncSettleService {
  private readonly turns = new KeyedQueue();
  private readonly settled = new Map<string, Map<string, number>>();
  private readonly undated = new Map<string, Set<string>>();

  public constructor(
    private readonly outboxes: SyncOutboxesService,
    private readonly unsent: SyncUnsentService,
  ) {}

  public acknowledge(
    writer: SyncWriter,
    { name, entries }: ReceivedWrites,
  ): Promise<void> {
    if (entries.length === 0) {
      return Promise.resolve();
    }
    return this.turns.run(writer.orgId, async () => {
      const settled = this.settledOf(writer.orgId);
      const { table, dated } = SYNCED_KINDS[name];
      for (const { args } of entries) {
        const key = keyOf(table, args.id);
        if (!dated) {
          this.undated.set(
            writer.orgId,
            (this.undated.get(writer.orgId) ?? new Set()).add(key),
          );
          continue;
        }
        const at = dateOf(args.updatedAt);
        settled.set(key, Math.max(settled.get(key) ?? 0, at));
      }
      await this.settle(writer, { name, entries });
    });
  }

  public drop(writer: SyncWriter, writes: ReceivedWrites): Promise<void> {
    return writes.entries.length === 0
      ? Promise.resolve()
      : this.turns.run(writer.orgId, () => this.settle(writer, writes));
  }

  public pullStarts(orgId: string): void {
    this.settled.delete(orgId);
    this.undated.delete(orgId);
  }

  public applying<Applied>(
    writer: SyncWriter,
    {
      changes,
      resending = false,
      apply,
    }: {
      changes: readonly SyncChange[];
      resending?: boolean;
      apply: (changes: readonly SyncChange[]) => Promise<Applied>;
    },
  ): Promise<Applied | null> {
    return this.turns.run(writer.orgId, async () => {
      const undated = this.undated.get(writer.orgId);
      if (
        changes.some(
          ({ table, row }) =>
            undated?.has(keyOf(table, String(row.id))) === true,
        )
      ) {
        return null;
      }
      await this.echoed(writer, changes);
      if (resending) {
        await this.held(writer, changes);
      }
      const settled = this.settledOf(writer.orgId);
      return apply(
        changes.filter(({ table, row }) => {
          const at = settled.get(keyOf(table, String(row.id)));
          return at === undefined || !(dateOf(row.updatedAt) < at);
        }),
      );
    });
  }

  private async settle(
    writer: SyncWriter,
    { name, entries }: ReceivedWrites,
  ): Promise<void> {
    await this.leave(writer, { name, entries });
    await this.unsent.settled(writer, {
      name,
      ids: entries.map(({ args }) => args.id),
    });
  }

  private async leave(
    writer: SyncWriter,
    { name, entries }: ReceivedWrites,
  ): Promise<void> {
    const sent = new Set(entries.map(sentKeyOf));
    const waiting = await this.outboxes.entriesOf(writer, {
      name,
      ids: entries.map(({ args }) => args.id),
    });
    const cameBack = new Set(
      waiting.filter((entry) => !sent.has(sentKeyOf(entry))).map(versionOf),
    );
    await this.outboxes.named(name).acknowledge(
      writer,
      entries
        .filter((entry) => !cameBack.has(versionOf(entry)))
        .map(({ args, revision }) => ({ id: args.id, revision })),
    );
  }

  private async held(
    writer: SyncWriter,
    changes: readonly SyncChange[],
  ): Promise<void> {
    const rows = Map.groupBy(changes, ({ table }) => table);
    for (const { name, table } of DATED_KINDS) {
      const served = new Map(
        (rows.get(table) ?? []).map(({ row }) => [
          String(row.id),
          dateOf(row.updatedAt),
        ]),
      );
      if (served.size === 0) {
        continue;
      }
      const waiting = await this.outboxes.entriesOf(writer, {
        name,
        ids: [...served.keys()],
      });
      await this.settle(writer, {
        name,
        entries: waiting.filter((entry) => {
          const at = served.get(entry.args.id) ?? Number.NaN;
          const mine = dateOf(entry.args.updatedAt);
          return SYNCED_KINDS[name].carriesContent && !deletesRow(entry)
            ? at > mine
            : at >= mine;
        }),
      });
    }
  }

  private async echoed(
    writer: SyncWriter,
    changes: readonly SyncChange[],
  ): Promise<void> {
    const unsent = (await this.unsent.of(writer)).filter(
      ({ name, overtaken }) =>
        overtaken === null &&
        name !== "commentThread.resolve" &&
        SYNCED_KINDS[name].dated,
    );
    if (unsent.length === 0) {
      return;
    }
    const dates = new Map(
      changes
        .filter(({ row }) => row.owner === writer.owner)
        .map(({ table, row }) => [
          keyOf(table, String(row.id)),
          dateOf(row.updatedAt),
        ]),
    );
    const pulled = unsent.map((each) => ({
      each,
      ahead:
        (dates.get(keyOf(SYNCED_KINDS[each.name].table, each.rowId)) ??
          Number.NaN) - each.rowUpdatedAt.getTime(),
    }));
    const came = pulled
      .filter(
        ({ each, ahead }) =>
          ahead === 0 && UNSENT_RULES[each.reason].mayBeReceived,
      )
      .map(({ each }) => each);
    const passed = pulled
      .filter(({ each, ahead }) => ahead > 0 && !each.retriesAlone)
      .map(({ each }) => each);
    for (const [name, group] of byName(came)) {
      const ids = group.map(({ rowId }) => rowId);
      await this.outboxes.named(name).acknowledge(
        writer,
        group.map(({ rowId, revision }) => ({ id: rowId, revision })),
      );
      await this.unsent.settled(writer, { name, ids });
    }
    for (const [name, group] of byName(passed)) {
      await this.overtaken(writer, { name, group });
    }
  }

  private async overtaken(
    writer: SyncWriter,
    {
      name,
      group,
    }: { name: SyncedName; group: readonly UnsentWriteAggregate[] },
  ): Promise<void> {
    const refused = new Map(
      group.map(({ rowId, revision }) => [rowId, revision]),
    );
    const entries = (
      await this.outboxes.entriesOf(writer, { name, ids: [...refused.keys()] })
    ).filter(({ args, revision }) => refused.get(args.id) === revision);
    if (!isIgnored({ name, reason: "overtaken", deletes: false })) {
      await this.unsent.overtaken(writer, { name, entries });
    }
    await this.leave(writer, { name, entries });
  }

  private settledOf(orgId: string): Map<string, number> {
    const known = this.settled.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const settled = new Map<string, number>();
    this.settled.set(orgId, settled);
    return settled;
  }
}
