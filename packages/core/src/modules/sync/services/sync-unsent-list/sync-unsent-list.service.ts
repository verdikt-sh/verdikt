import { Inject, Injectable } from "@nestjs/common";
import {
  deletesRow,
  type SyncOutboxEntry,
  type SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import {
  ShareableDocumentService,
  type TooLargeDocument,
} from "@repo/core/modules/shareable-document/shareable-document.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncUnsent } from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import { UNSENT_RULES } from "@repo/core/modules/sync/domain/unsent-write/unsent-rules.catalog";
import {
  unsentIdOf,
  type UnsentWriteAggregate,
} from "@repo/core/modules/sync/domain/unsent-write/unsent-write.aggregate";
import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import type { UnsentListPort } from "@repo/core/modules/sync/services/sync-unsent-list/unsent-list.port";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import {
  UNSENT_SUBJECTS,
  type UnsentSubject,
  type UnsentSubjects,
} from "@repo/core/modules/sync/services/unsent-subject/unsent-subject.port";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";

interface HeldWrite {
  unsent: UnsentWriteAggregate;
  entry: SyncOutboxEntry;
}

interface ShownUnsent {
  causes: HeldWrite[];
  inside: ReadonlyMap<string, number>;
  waiting: number;
}

const NOTHING_SHOWN: ShownUnsent = {
  causes: [],
  inside: new Map(),
  waiting: 0,
};

export interface UnsentCounts {
  unsent: SyncUnsent;
  waiting: number;
  pending: boolean;
}

function tooLargeIdOf({ taskId, path }: TooLargeDocument): string {
  return `too-large:${taskId}:${path}`;
}

function tooLargeItemOf(
  document: TooLargeDocument,
  titles: ReadonlyMap<string, string>,
): UnsentItemResponseDto {
  const { taskId, path, size, maxBytes, since } = document;
  const id = tooLargeIdOf(document);
  return {
    id,
    kind: "document",
    rowId: id,
    taskId,
    taskTitle: titles.get(taskId) ?? null,
    title: path.slice(path.lastIndexOf("/") + 1),
    path,
    threadId: null,
    deleted: false,
    reason: "too-large",
    since: since.toISOString(),
    nextAttemptAt: null,
    retries: false,
    retryable: false,
    copies: false,
    inside: 0,
    tooLarge: { size, maxBytes },
  };
}

@Injectable()
export class SyncUnsentListService implements UnsentListPort {
  private readonly tooLargeSeen = new Map<string, string>();
  private tooLargeChanges = 0;

  public constructor(
    @Inject(UNSENT_SUBJECTS) private readonly subjects: UnsentSubjects,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly outboxes: SyncOutboxesService,
    private readonly unsent: SyncUnsentService,
    private readonly retries: SyncRetryService,
    private readonly tasks: TaskService,
    private readonly team: TeamService,
    private readonly documents: ShareableDocumentService,
  ) {}

  private get version(): number {
    return this.unsent.version + this.tooLargeChanges;
  }

  public none(): SyncUnsent {
    return { count: 0, waiting: 0, version: this.version, trouble: false };
  }

  public async counts(writer: SyncWriter): Promise<UnsentCounts> {
    const [waiting, shown, tooLarge] = await Promise.all([
      this.outboxes.waitingInAll(writer),
      this.shown(writer),
      this.tooLarge(writer),
    ]);
    const unlisted = Math.max(0, waiting - shown.waiting);
    const trouble = this.retries.inTrouble(writer.orgId);
    return {
      unsent: {
        count: shown.causes.length + tooLarge.length,
        waiting: unlisted,
        version: this.version,
        trouble,
      },
      waiting,
      pending: !trouble && unlisted > 0,
    };
  }

  public async failuresOf(writer: SyncWriter): Promise<number> {
    const trouble = this.retries.inTrouble(writer.orgId);
    const [shown, tooLarge, waiting] = await Promise.all([
      this.shown(writer),
      this.documents.tooLarge(writer),
      trouble ? this.outboxes.waitingInAll(writer) : 0,
    ]);
    return (
      shown.causes.length +
      tooLarge.length +
      Math.max(0, waiting - shown.waiting)
    );
  }

  public async list(orgId: string): Promise<UnsentItemResponseDto[]> {
    const organisation = await this.organisations.findAttachedTo(orgId);
    if (organisation === null) {
      return [];
    }
    const [{ causes, inside }, tooLarge] = await Promise.all([
      this.shown(organisation.writer),
      this.documents.tooLarge(organisation.writer),
    ]);
    const subjects = await this.described(causes);
    const titles = await this.titlesOf(orgId, [
      ...[...subjects.values()].flatMap(({ taskId }) => taskId ?? []),
      ...tooLarge.map(({ taskId }) => taskId),
    ]);
    const writes = causes.flatMap(({ unsent, entry }) => {
      const subject = subjects.get(unsent.id);
      return subject === undefined
        ? []
        : [
            {
              ...subject,
              id: unsent.id,
              rowId: unsent.rowId,
              taskTitle: titles.get(subject.taskId ?? "") ?? null,
              deleted: deletesRow(entry),
              reason: unsent.reason,
              since: unsent.firstFailedAt.toISOString(),
              nextAttemptAt: unsent.nextAttemptAt?.toISOString() ?? null,
              retries: unsent.retriesAlone,
              retryable: unsent.retryable,
              inside: inside.get(unsent.id) ?? 0,
              tooLarge: null,
            },
          ];
    });
    return [
      ...writes,
      ...tooLarge.map((document) => tooLargeItemOf(document, titles)),
    ].toSorted((left, right) => right.since.localeCompare(left.since));
  }

  public async textOf({
    orgId,
    id,
  }: {
    orgId: string;
    id: string;
  }): Promise<string | null> {
    const organisation = await this.organisations.findAttachedTo(orgId);
    if (organisation === null) {
      return null;
    }
    const { writer } = organisation;
    const unsent = (await this.unsent.of(writer)).find(
      (each) => each.id === id,
    );
    if (unsent === undefined) {
      return null;
    }
    const [held] = await this.held(writer, [unsent]);
    return held === undefined
      ? null
      : this.subjects[unsent.name].textOf(held.entry);
  }

  private async tooLarge(writer: SyncWriter): Promise<TooLargeDocument[]> {
    const documents = await this.documents.tooLarge(writer);
    const seen = JSON.stringify(documents);
    const before = this.tooLargeSeen.get(writer.orgId) ?? "[]";
    if (before !== seen) {
      this.tooLargeSeen.set(writer.orgId, seen);
      this.tooLargeChanges += 1;
    }
    return documents;
  }

  private async held(
    writer: SyncWriter,
    all: readonly UnsentWriteAggregate[],
  ): Promise<HeldWrite[]> {
    const byName = Map.groupBy(all, ({ name }) => name);
    const held = await Promise.all(
      [...byName].map(async ([name, named]) => {
        const waiting = named.filter(({ overtaken }) => overtaken === null);
        const entries = new Map(
          (waiting.length === 0
            ? []
            : await this.outboxes.entriesOf(writer, {
                name,
                ids: waiting.map(({ rowId }) => rowId),
              })
          ).map((entry) => [entry.args.id, entry]),
        );
        return named.flatMap((unsent) => {
          const entry =
            unsent.overtaken === null
              ? entries.get(unsent.rowId)
              : { args: unsent.overtaken, revision: unsent.revision };
          return entry === undefined ? [] : [{ unsent, entry }];
        });
      }),
    );
    return held.flat();
  }

  private async shown(writer: SyncWriter): Promise<ShownUnsent> {
    const shown = (await this.unsent.of(writer)).filter((each) => each.shown);
    if (shown.length === 0) {
      return NOTHING_SHOWN;
    }
    const held = await this.held(writer, shown);
    const ids = new Set(held.map(({ unsent }) => unsent.id));
    const inside = new Map<string, number>();
    const causes = held.filter(({ unsent, entry }) => {
      const parent = UNSENT_RULES[unsent.reason].waitsForParent
        ? this.subjects[unsent.name].parentOf(entry)
        : null;
      const parentId =
        parent === null ? null : unsentIdOf({ orgId: writer.orgId, ...parent });
      if (parentId === null || !ids.has(parentId)) {
        return true;
      }
      inside.set(parentId, (inside.get(parentId) ?? 0) + 1);
      return false;
    });
    return {
      causes: causes.toSorted(
        (left, right) =>
          right.unsent.firstFailedAt.getTime() -
          left.unsent.firstFailedAt.getTime(),
      ),
      inside,
      waiting: held.filter(({ unsent }) => unsent.overtaken === null).length,
    };
  }

  private async described(
    causes: readonly HeldWrite[],
  ): Promise<ReadonlyMap<string, UnsentSubject>> {
    const groups = Map.groupBy(
      causes,
      ({ unsent: { name, overtaken } }) =>
        `${name}:${String(overtaken !== null)}`,
    );
    const described = await Promise.all(
      [...groups.values()].map(async (group) => {
        const [first] = group;
        if (first === undefined) return [];
        const subjects = await this.subjects[first.unsent.name].describe(
          group.map(({ entry }) => entry),
        );
        return group.flatMap(({ unsent }) => {
          const subject = subjects.get(unsent.rowId);
          return subject === undefined ? [] : [[unsent.id, subject] as const];
        });
      }),
    );
    return new Map(described.flat());
  }

  private async titlesOf(
    orgId: string,
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const [mine, theirs] = await Promise.all([
      this.tasks.titlesOf(taskIds),
      this.team.titlesOf(orgId, taskIds),
    ]);
    return new Map([...theirs, ...mine]);
  }
}
