import { createHash } from "node:crypto";

import { Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { leaveOnceConfirmed } from "@repo/core/libs/fs/leave-once-confirmed";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import type {
  MovableItem,
  StorageMoveAggregate,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type {
  MoveReason,
  ProofOutcome,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { ArchivedTasksService } from "@repo/core/modules/storage-move/services/archived-tasks/archived-tasks.service";
import { ServerKeepingService } from "@repo/core/modules/storage-move/services/server-keeping/server-keeping.service";
import {
  type ArchivedMovable,
  archivedMovable,
  type Brought,
  broughtOf,
  broughtWithout,
  type ItemFacts,
  type KnownItem,
  type MovableItems,
  type ProvenFiles,
  refused,
  type TakeAwayInput,
} from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";
import {
  type ServerDocumentList,
  SyncService,
} from "@repo/core/modules/sync/sync.service";
import {
  type PutBackFile,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

type Listed = Extract<ServerDocumentList, { kind: "listed" }>;

type OnServer =
  | { kind: "read"; file: PutBackFile }
  | { kind: "refused" }
  | { kind: "unreachable" };

const LISTS_AT_ONCE = 8;

function hashOf(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

@Injectable()
export class DocumentMoveService implements MovableItems {
  public readonly kind = "archived-documents";

  public readonly sending = null;

  public readonly agentFiles = null;

  private readonly logger: LoggerPort;

  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly tasks: ArchivedTasksService,
    private readonly sync: SyncService,
    private readonly server: ServerService,
    private readonly keeping: ServerKeepingService,
    private readonly storage: DeviceStorageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "storage-move" });
  }

  public async archived(): Promise<ArchivedMovable[]> {
    const [held, archived] = await Promise.all([
      this.worktrees.documents.leaving.held(),
      this.tasks.all(),
    ]);
    return held.flatMap(({ taskId, bytes }) =>
      archivedMovable(archived.get(taskId), {
        kind: this.kind,
        itemId: taskId,
        name: null,
        bytes,
      }),
    );
  }

  public async here(itemIds: readonly string[]): Promise<ReadonlySet<string>> {
    const held = await this.worktrees.documents.leaving.held();
    const kept = new Set(held.map(({ taskId }) => taskId));
    return new Set(itemIds.filter((id) => kept.has(id)));
  }

  public async facts({
    itemId,
    taskId,
    orgId,
  }: MovableItem): Promise<ItemFacts> {
    const [task, held, sends] = await Promise.all([
      this.tasks.of(taskId),
      this.storage.removalHeldAmong([{ kind: this.kind, id: itemId }]),
      this.storage.sends(orgId, "documents"),
    ]);
    const { isReachable, isKept, at, now } = await this.keeping.of({
      orgId,
      kind: "documents",
      sentAt: () => this.oldestSent(orgId, itemId),
      archivedAt: task?.archivedAt ?? null,
    });
    return {
      now,
      isArchived: task !== null,
      isRunning: held.length > 0,
      isPersonal: task !== null && (task.isPersonal || task.orgId !== orgId),
      agentContinues: true,
      sends,
      sendsRest: true,
      isReachable,
      isKeptByServer: isKept,
      serverDeletesAt: at,
    };
  }

  public factsOfAll(items: readonly MovableItem[]): Promise<KnownItem[]> {
    return inBatches(items, {
      size: LISTS_AT_ONCE,
      map: async (item) => ({ item, facts: await this.facts(item) }),
    });
  }

  public async prove({ itemId, orgId }: MovableItem): Promise<ProofOutcome> {
    const held = await this.worktrees.documents.leaving.contentsOf(itemId);
    if (held === null || held.files.length === 0) {
      return refused("changed");
    }
    const listed = await this.listed(orgId, itemId);
    if (listed === null) {
      return refused("unreachable");
    }
    let sent = 0;
    for (const { path, hash } of held.files) {
      const onServer = await this.onServer({ listed, taskId: itemId, path });
      if (onServer === null) {
        return refused(sent === 0 ? "not-sent" : "rest-not-sent");
      }
      if (onServer.kind === "unreachable") {
        return refused("unreachable");
      }
      if (
        onServer.kind === "refused" ||
        hashOf(onServer.file.content) !== hash
      ) {
        return refused("copy-differs");
      }
      sent += 1;
    }
    return {
      kind: "proven",
      proof: {
        copyId: itemId,
        contents: held.contents,
        bytes: held.files.reduce((sum, { bytes }) => sum + bytes, 0),
        files: held.files.length,
        isMasked: false,
      },
      files: held.files.map(({ path, bytes, hash }) => ({
        path,
        bytes,
        hash,
        sentHash: hash,
        isDatabase: false,
        source: { size: bytes, mtimeMs: 0 },
      })),
    };
  }

  public takeAway({
    moveId,
    item: { itemId },
    proof: { contents },
    confirm,
  }: TakeAwayInput): Promise<MoveReason | null> {
    const { leaving } = this.worktrees.documents;
    return leaveOnceConfirmed<MoveReason>(
      {
        setAside: () =>
          leaving.setAside(itemId, { leavingId: moveId, contents }),
        putBack: () => leaving.putBack(moveId),
        drop: () => leaving.drop(moveId),
      },
      {
        confirm: () => confirm("kept"),
        stuck: (err) => {
          this.logger.warn("the documents of a task could not be set aside", {
            taskId: itemId,
            err,
          });
        },
      },
    );
  }

  public async putBack({
    id,
    itemId,
    proof,
  }: StorageMoveAggregate): Promise<"gone" | "here"> {
    const { leaving } = this.worktrees.documents;
    await leaving.putBack(id);
    const here = await leaving.contentsOf(itemId);
    return here === null || here.contents !== proof?.contents ? "gone" : "here";
  }

  public finish(moveId: string): Promise<void> {
    return this.worktrees.documents.leaving.drop(moveId);
  }

  public async bringBack(
    { itemId: taskId, orgId }: StorageMoveAggregate,
    proven: ProvenFiles,
  ): Promise<Brought> {
    const { leaving } = this.worktrees.documents;
    const here = await leaving.contentsOf(taskId);
    const held = new Map(here?.files.map(({ path, hash }) => [path, hash]));
    const paths = (proven ?? []).flatMap(({ path }) => path ?? []);
    if (
      proven?.every(({ path, hash }) => held.get(path ?? "") === hash) === true
    ) {
      return broughtOf("back");
    }
    const listed = await this.listed(orgId, taskId);
    if (listed === null) {
      return broughtOf("unreachable");
    }
    const files: PutBackFile[] = [];
    const lost: string[] = [];
    for (const path of paths) {
      const read = await this.onServer({ listed, taskId, path });
      if (read === null) {
        lost.push(path);
      } else if (read.kind === "read") {
        files.push(read.file);
      } else {
        return broughtOf(read.kind === "refused" ? "damaged" : read.kind);
      }
    }
    if (files.length === 0) {
      return { brought: "gone", lost };
    }
    if (held.size > 0) {
      await this.worktrees.setKeptAside(taskId);
    }
    return (await leaving.keepFiles({ taskId, files }))
      ? broughtWithout(lost)
      : broughtOf("open");
  }

  public async heldByServer(
    orgId: string,
    moves: readonly StorageMoveAggregate[],
  ): Promise<ReadonlySet<string> | null> {
    const unread = new AbortController();
    const held = await inBatches(moves, {
      size: LISTS_AT_ONCE,
      signal: unread.signal,
      map: async ({ itemId }) => {
        const listed = await this.listed(orgId, itemId);
        if (listed === null) {
          unread.abort();
        }
        return listed === null || listed.documents.length === 0 ? [] : [itemId];
      },
    });
    return unread.signal.aborted ? null : new Set(held.flat());
  }

  private async listed(orgId: string, taskId: string): Promise<Listed | null> {
    if ((await this.server.membership(orgId)) === null) {
      return null;
    }
    const listed = await this.sync.documentsOf(taskId);
    return listed.kind === "listed" ? listed : null;
  }

  private async oldestSent(
    orgId: string,
    taskId: string,
  ): Promise<Date | "unreachable" | null> {
    const listed = await this.listed(orgId, taskId);
    if (listed === null) {
      return "unreachable";
    }
    const dates = listed.documents.map(({ updatedAt }) =>
      Date.parse(updatedAt),
    );
    return dates.length === 0 ? null : new Date(Math.min(...dates));
  }

  private async onServer({
    listed: { identity, documents },
    taskId,
    path,
  }: {
    listed: Listed;
    taskId: string;
    path: string;
  }): Promise<OnServer | null> {
    const document = documents.find((one) => one.path === path);
    if (document === undefined) {
      return null;
    }
    const read = await this.sync.readDocument({ identity, taskId, document });
    return read.kind === "read"
      ? { kind: "read", file: { path, content: read.bytes } }
      : read;
  }
}
