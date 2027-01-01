import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  type SyncOutbox,
  type SyncOutboxEntry,
  type SyncWriter,
  WITHDRAWN_REVISION,
} from "@repo/core/libs/sync/sync-outbox";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { SyncChange } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  UNSENT_WRITE_REPOSITORY,
  type UnsentRows,
  type UnsentWriteRepositoryPort,
} from "@repo/core/modules/sync/database/unsent-write/unsent-write.repository.port";
import { SYNCED_KINDS } from "@repo/core/modules/sync/domain/synced-kind/synced-kind.catalog";
import { UNSENT_RULES } from "@repo/core/modules/sync/domain/unsent-write/unsent-rules.catalog";
import { UnsentWriteAggregate } from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import type {
  SyncedName,
  UnsentReason,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.types";
import { WritesRefusedEvent } from "@repo/core/modules/sync/domain/unsent-write/writes-refused.event";
import { WritesSettledEvent } from "@repo/core/modules/sync/domain/unsent-write/writes-settled.event";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import {
  UNSENT_SUBJECTS,
  type UnsentSubjects,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";

export interface SendableInput {
  outbox: SyncOutbox;
  limit: number;
  sent: ReadonlySet<string>;
}

export interface Sendable {
  entries: readonly SyncOutboxEntry[];
  first: boolean;
}

export interface FailedEntry {
  entry: SyncOutboxEntry;
  reason: UnsentReason;
}

export interface NewUnsentWrites {
  name: SyncedName;
  failed: readonly FailedEntry[];
}

export interface OvertakenWrites {
  name: SyncedName;
  entries: readonly SyncOutboxEntry[];
}

export function sentKeyOf({ args, revision }: SyncOutboxEntry): string {
  return `${args.id}:${String(revision)}:${args.updatedAt}`;
}

@Injectable()
export class SyncUnsentService {
  private changes = 0;
  private readonly afterPull = new Map<string, Set<string>>();
  private readonly newlyRefused = new Set<string>();
  private readonly toldRefused = new Set<string>();

  public constructor(
    @Inject(UNSENT_WRITE_REPOSITORY)
    private readonly unsent: UnsentWriteRepositoryPort,
    private readonly outboxes: SyncOutboxesService,
    @Inject(UNSENT_SUBJECTS) private readonly subjects: UnsentSubjects,
    private readonly clock: ClockService,
    private readonly events: EventBus,
  ) {}

  public get version(): number {
    return this.changes;
  }

  public of(writer: SyncWriter): Promise<UnsentWriteAggregate[]> {
    return this.unsent.findOf(writer);
  }

  public async sendable(
    writer: SyncWriter,
    { outbox, limit, sent }: SendableInput,
  ): Promise<Sendable> {
    const known = new Map(
      (await this.unsent.findOfName(writer, outbox.name))
        .filter(({ overtaken }) => overtaken === null)
        .map((unsent) => [unsent.rowId, unsent]),
    );
    const most = Math.min(limit, outbox.pageMax ?? limit);
    const entries = await outbox.outboxPage(
      writer,
      most + known.size + sent.size,
    );
    const at = this.clock.now();
    const held = new Set(
      entries.map(({ args, revision }) => `${args.id}:${String(revision)}`),
    );
    const due: SyncOutboxEntry[] = [];
    const fresh = entries.filter((entry) => {
      if (sent.has(sentKeyOf(entry))) {
        return false;
      }
      const unsent = known.get(entry.args.id);
      if (
        unsent === undefined ||
        (entry.revision !== unsent.revision &&
          (entry.revision !== WITHDRAWN_REVISION ||
            !held.has(`${unsent.rowId}:${String(unsent.revision)}`)))
      ) {
        return true;
      }
      if (unsent.isDue(at)) {
        due.push(entry);
      }
      return false;
    });
    return fresh.length > 0
      ? { entries: fresh.slice(0, most), first: true }
      : { entries: due.slice(0, 1), first: false };
  }

  public async failed(
    writer: SyncWriter,
    { name, failed }: NewUnsentWrites,
  ): Promise<ReadonlySet<string>> {
    const at = this.clock.now();
    const known = new Map(
      (
        await this.unsent.findRows(writer, {
          name,
          ids: failed.map(({ entry: { args } }) => args.id),
        })
      ).map((unsent) => [unsent.rowId, unsent]),
    );
    const told = new Set<string>();
    for (const { entry, reason } of failed) {
      const { args, revision } = entry;
      const failure = { reason, at, random: Math.random() };
      const before = known.get(args.id);
      const refusedBefore = before?.retriesAlone === false;
      if (before?.reason !== reason || before.revision !== revision) {
        told.add(args.id);
      }
      if (!refusedBefore && !UnsentWriteAggregate.isTriedAgain(reason)) {
        this.newlyRefused.add(writer.orgId);
      }
      if (before?.revision === revision) {
        before.failedAgain(failure);
        continue;
      }
      known.set(
        args.id,
        UnsentWriteAggregate.fail(
          {
            ...writer,
            name,
            rowId: args.id,
            revision,
            rowUpdatedAt: new Date(args.updatedAt),
          },
          { ...failure, shownBefore: before?.shown ?? false },
        ),
      );
    }
    await this.unsent.save([...known.values()]);
    this.changes += 1;
    return told;
  }

  public async settled(writer: SyncWriter, rows: UnsentRows): Promise<void> {
    if (rows.ids.length === 0) {
      return;
    }
    await this.drop(await this.unsent.findRows(writer, rows));
    if (SYNCED_KINDS[rows.name].hasChildren) {
      await this.makeDue(
        (await this.unsent.findOf(writer)).filter(
          ({ reason }) => UNSENT_RULES[reason].waitsForParent,
        ),
      );
    }
  }

  public async overtaken(
    writer: SyncWriter,
    { name, entries }: OvertakenWrites,
  ): Promise<void> {
    const at = this.clock.now();
    const refused = new Map(entries.map(({ args }) => [args.id, args]));
    const known = await this.unsent.findRows(writer, {
      name,
      ids: [...refused.keys()],
    });
    await this.unsent.save(
      known.flatMap((unsent) => {
        const args = refused.get(unsent.rowId);
        return args === undefined ? [] : [unsent.overtakenBy(at, args)];
      }),
    );
    if (known.some(({ retriesAlone }) => retriesAlone)) {
      this.newlyRefused.add(writer.orgId);
    }
    await this.drop(known);
  }

  public async dismiss(writer: SyncWriter, id: string): Promise<void> {
    await this.drop(
      (await this.unsent.findOf(writer)).filter(
        (unsent) => unsent.id === id && !unsent.retryable,
      ),
    );
    await this.refusalsTold(writer.orgId);
  }

  public async refusalsTold(orgId: string): Promise<void> {
    if (!this.newlyRefused.has(orgId) && !this.toldRefused.has(orgId)) {
      return;
    }
    const count = (await this.unsent.findAll()).filter(
      (unsent) => unsent.orgId === orgId && !unsent.retriesAlone,
    ).length;
    const isNew = this.newlyRefused.delete(orgId);
    if (count === 0) {
      this.refusalsSettled(orgId);
    } else if (isNew) {
      this.toldRefused.add(orgId);
      this.events.publish(new WritesRefusedEvent(orgId, count));
    }
  }

  public async prune(writer: SyncWriter): Promise<void> {
    const known = (await this.unsent.findOf(writer)).filter(
      ({ overtaken }) => overtaken === null,
    );
    for (const name of new Set(known.map((unsent) => unsent.name))) {
      const named = known.filter((unsent) => unsent.name === name);
      const entries = await this.outboxes.entriesOf(writer, {
        name,
        ids: named.map(({ rowId }) => rowId),
        onlySendable: true,
      });
      const held = new Set(
        entries.map(({ args, revision }) => `${args.id}:${String(revision)}`),
      );
      await this.drop(
        named.filter(
          ({ rowId, revision }) => !held.has(`${rowId}:${String(revision)}`),
        ),
      );
    }
  }

  public async launched(): Promise<void> {
    const unsent = await this.unsent.findAll();
    await this.tryAgain(unsent);
  }

  public awaitingPull(orgId: string): ReadonlySet<string> {
    return new Set(this.afterPull.get(orgId));
  }

  public async caughtUp(
    writer: SyncWriter,
    awaited: ReadonlySet<string>,
  ): Promise<boolean> {
    if (awaited.size === 0) {
      return false;
    }
    const waiting = this.afterPull.get(writer.orgId);
    for (const id of awaited) waiting?.delete(id);
    await this.makeDue(
      (await this.unsent.findOf(writer)).filter(({ id }) => awaited.has(id)),
    );
    return true;
  }

  public async parentsBack(
    writer: SyncWriter,
    changes: readonly SyncChange[],
  ): Promise<boolean> {
    const back = new Set(
      changes
        .filter(({ row }) => typeof row.deletedAt !== "string")
        .map(({ table, row }) => `${table}:${String(row.id)}`),
    );
    const waiting = (await this.unsent.findOf(writer)).filter(
      ({ reason }) => UNSENT_RULES[reason].waitsForParent,
    );
    const due: UnsentWriteAggregate[] = [];
    for (const [name, group] of Map.groupBy(waiting, (each) => each.name)) {
      const entries = await this.outboxes.entriesOf(writer, {
        name,
        ids: group.map(({ rowId }) => rowId),
      });
      const freed = new Set(
        entries
          .filter((entry) => {
            const parent = this.subjects[name].parentOf(entry);
            return (
              parent !== null &&
              back.has(`${SYNCED_KINDS[parent.name].table}:${parent.rowId}`)
            );
          })
          .map(({ args }) => args.id),
      );
      due.push(...group.filter(({ rowId }) => freed.has(rowId)));
    }
    await this.makeDue(due);
    return due.length > 0;
  }

  public async triesSoon(writer: SyncWriter): Promise<boolean> {
    const unsent = await this.unsent.findOf(writer);
    return unsent.some(
      ({ reason, shown }) => !shown && UNSENT_RULES[reason].retry === "soon",
    );
  }

  public async serverSaves(
    writer: SyncWriter,
    restedForMs: number,
  ): Promise<void> {
    const at = this.clock.now();
    await this.makeDue(
      (await this.unsent.findOf(writer)).filter(
        (unsent) =>
          UNSENT_RULES[unsent.reason].retry === "soon" &&
          !unsent.isDue(at) &&
          unsent.restedSince(at, restedForMs),
      ),
    );
  }

  public async retrySoon(orgIds: readonly string[]): Promise<void> {
    await this.makeDue(
      (await this.unsent.findAll()).filter(
        (unsent) => orgIds.includes(unsent.orgId) && unsent.retriesAlone,
      ),
    );
  }

  public async retry(
    writer: SyncWriter,
    ids: readonly string[] | null,
  ): Promise<void> {
    const wanted = ids === null ? null : new Set(ids);
    await this.tryAgain(
      (await this.unsent.findOf(writer)).filter(
        ({ id }) => wanted === null || wanted.has(id),
      ),
    );
  }

  public async startOver(writer: SyncWriter): Promise<void> {
    const at = this.clock.now();
    const unsent = await this.unsent.findOf(writer);
    for (const each of unsent) {
      each.startOver(at);
    }
    await this.unsent.save(unsent);
  }

  public async nextAttemptAt(writer: SyncWriter): Promise<Date | null> {
    const dates = (await this.unsent.findOf(writer)).flatMap(
      ({ nextAttemptAt }) => nextAttemptAt ?? [],
    );
    return dates.reduce<Date | null>(
      (first, at) => (first === null || at < first ? at : first),
      null,
    );
  }

  public forget(orgId: string): Promise<void> {
    this.changes += 1;
    this.afterPull.delete(orgId);
    this.newlyRefused.delete(orgId);
    this.refusalsSettled(orgId);
    return this.unsent.forget(orgId);
  }

  private refusalsSettled(orgId: string): void {
    if (this.toldRefused.delete(orgId)) {
      this.events.publish(new WritesSettledEvent(orgId));
    }
  }

  private async tryAgain(
    unsent: readonly UnsentWriteAggregate[],
  ): Promise<void> {
    for (const { orgId, id, retryable, retriesAlone } of unsent) {
      if (retryable && !retriesAlone) {
        const waiting = this.afterPull.get(orgId) ?? new Set();
        this.afterPull.set(orgId, waiting.add(id));
      }
    }
    await this.makeDue(unsent.filter(({ retriesAlone }) => retriesAlone));
  }

  private async makeDue(
    unsent: readonly UnsentWriteAggregate[],
  ): Promise<void> {
    const at = this.clock.now();
    for (const each of unsent) {
      each.retryNow(at);
    }
    await this.unsent.save(unsent);
  }

  private async drop(unsent: readonly UnsentWriteAggregate[]): Promise<void> {
    if (unsent.length > 0) {
      await this.unsent.deleteAll(unsent);
      this.changes += 1;
    }
  }
}
