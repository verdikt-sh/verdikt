import { Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { ConversationDownloadService } from "@repo/core/modules/conversation-download/conversation-download.service";
import {
  type ConversationReadBack,
  CoreConversationUploadService,
} from "@repo/core/modules/conversation-upload/conversation-upload.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { isServerWide } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  type ServerConversationCopy,
  ServerService,
} from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import type {
  MovableItem,
  StorageMoveAggregate,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type {
  MoveReason,
  ProofOutcome,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { ArchivedTasksService } from "@repo/core/modules/storage-move/services/archived-tasks/archived-tasks.service";
import { ConversationSendingService } from "@repo/core/modules/storage-move/services/conversation-sending/conversation-sending.service";
import { ServerKeepingService } from "@repo/core/modules/storage-move/services/server-keeping/server-keeping.service";
import {
  type AgentFilesBeside,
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

type SentDates = (orgId: string) => Promise<ReadonlyMap<string, Date> | null>;

const LOOKS_AT_ONCE = 16;

const NO_DOWNLOADS: ReadonlyMap<string, number> = new Map();

function reasonOf(
  read: Exclude<ConversationReadBack, { kind: "equal" }>,
): MoveReason {
  if (read.kind === "differs") {
    return "copy-differs";
  }
  if (read.kind !== "missing") {
    return read.kind;
  }
  if (read.why === "pruned") {
    return "copy-differs";
  }
  if (read.why === "server-outdated") {
    return "not-kept-by-server";
  }
  if (read.why === "secrets-hidden" || read.why === "secrets-lost") {
    return "secret-forgotten";
  }
  return read.path === null ? "not-sent" : "rest-not-sent";
}

@Injectable()
export class ConversationMoveService implements MovableItems {
  public readonly kind = "conversations";

  public readonly agentFiles: AgentFilesBeside = {
    canLetGo: (move, files) => this.canLetGo(move, files),
    holdAll: (move, files) => this.holdAll(move, files),
  };

  public constructor(
    public readonly sending: ConversationSendingService,
    private readonly sessions: SessionService,
    private readonly tasks: ArchivedTasksService,
    private readonly uploads: CoreConversationUploadService,
    private readonly downloads: ConversationDownloadService,
    private readonly server: ServerService,
    private readonly keeping: ServerKeepingService,
    private readonly storage: DeviceStorageService,
  ) {}

  public async archived(): Promise<ArchivedMovable[]> {
    const [stored, archived] = await Promise.all([
      this.sessions.storage.conversations(NO_DOWNLOADS),
      this.tasks.all(),
    ]);
    return stored.flatMap(({ sessionId, taskId, title, bytes }) =>
      archivedMovable(taskId === null ? undefined : archived.get(taskId), {
        kind: this.kind,
        itemId: sessionId,
        name: title,
        bytes,
      }),
    );
  }

  public async here(itemIds: readonly string[]): Promise<ReadonlySet<string>> {
    const asked = new Set(itemIds);
    const stored = await this.sessions.storage.conversations(NO_DOWNLOADS);
    return new Set(
      stored.flatMap(({ sessionId }) =>
        asked.has(sessionId) ? [sessionId] : [],
      ),
    );
  }

  public facts(item: MovableItem): Promise<ItemFacts> {
    return this.factsWith(item, this.sentDatesOf([item]));
  }

  public factsOfAll(items: readonly MovableItem[]): Promise<KnownItem[]> {
    const sentDates = this.sentDatesOf(items);
    return inBatches(items, {
      size: LOOKS_AT_ONCE,
      map: async (item) => ({
        item,
        facts: await this.factsWith(item, sentDates),
      }),
    });
  }

  private async factsWith(
    { itemId, taskId, orgId }: MovableItem,
    sentDates: SentDates,
  ): Promise<ItemFacts> {
    const [task, leaving, sends, sendsRest, sent] = await Promise.all([
      this.tasks.of(taskId),
      this.sessions.kept.leaving.factsOf(itemId),
      this.storage.sends(orgId, "conversations"),
      this.storage.sends(orgId, "side"),
      this.uploads.serverCopyOf(itemId),
    ]);
    const { isReachable, isKept, at, now } = await this.keeping.of({
      orgId,
      kind: "conversations",
      sentAt: async () => {
        const dates = await sentDates(orgId);
        return dates === null
          ? "unreachable"
          : (dates.get(sent?.copyId ?? "") ?? null);
      },
      archivedAt: task?.archivedAt ?? null,
    });
    return {
      now,
      isArchived: task !== null && leaving !== null,
      isRunning: leaving?.isRunning ?? true,
      isPersonal: task !== null && (task.isPersonal || task.orgId !== orgId),
      agentContinues: leaving?.continuesFromServer ?? false,
      sends,
      sendsRest,
      isReachable,
      isKeptByServer: isKept,
      serverDeletesAt: at,
    };
  }

  public async prove({ itemId }: MovableItem): Promise<ProofOutcome> {
    const [whose, sent] = await Promise.all([
      this.sessions.kept.whoseIs(itemId),
      this.uploads.serverCopyOf(itemId),
    ]);
    if (whose === null || sent?.sessionId !== itemId) {
      return refused("not-sent");
    }
    const of = { sessionId: itemId, conversationId: whose.conversationId };
    const before = await this.sessions.kept.refreshed(of, {
      onlyAdds: true,
    });
    if (typeof before === "string") {
      return refused(before === "too-large" ? "too-large" : "changed");
    }
    const read = await this.uploads.readBack(itemId);
    if (read.kind !== "equal") {
      return refused(reasonOf(read));
    }
    const after = await this.sessions.kept.whole(of);
    if (after?.copy !== before.copy || read.copyId !== sent.copyId) {
      return refused("changed");
    }
    return {
      kind: "proven",
      proof: {
        copyId: read.copyId,
        contents: before.copy,
        bytes: read.bytes,
        files: before.files.length,
        isMasked: read.isMasked,
      },
      files: read.files,
    };
  }

  public async takeAway({
    moveId,
    item,
    proof,
    confirm,
  }: TakeAwayInput): Promise<MoveReason | null> {
    const choices = await this.storage.choices();
    return this.sessions.kept.leaving.takeAway(item.itemId, {
      leavingId: moveId,
      copy: proof.contents,
      withAgentFiles: choices?.removeAgentFiles === true,
      confirm,
    });
  }

  public async putBack(
    { id, itemId, proof }: StorageMoveAggregate,
    files: ProvenFiles,
  ): Promise<"gone" | "here"> {
    const { kept } = this.sessions;
    await kept.leaving.putBack(id);
    const whose = await kept.whoseIs(itemId);
    const copy =
      whose === null ? null : await kept.whole({ ...whose, sessionId: itemId });
    if (copy !== null && copy.copy === proof?.contents) {
      return "here";
    }
    const held = await kept.leaving.holds(itemId, files ?? []);
    return held === "all" || (held === "nothing" && copy !== null)
      ? "here"
      : "gone";
  }

  public finish(moveId: string): Promise<void> {
    return this.sessions.kept.leaving.drop(moveId);
  }

  public async bringBack(
    { itemId, taskId, proof }: StorageMoveAggregate,
    files: ProvenFiles,
  ): Promise<Brought> {
    const { kept } = this.sessions;
    const whose = await kept.whoseIs(itemId);
    if (whose === null || proof === null || files === null) {
      return broughtOf("gone");
    }
    const of = { sessionId: itemId, conversationId: whose.conversationId };
    const held = await kept.leaving.holds(itemId, files);
    if (held === "all" && (await this.isKeptWhole(of, files))) {
      return broughtOf("back");
    }
    const copy = await kept.whole(of);
    if (held === "nothing" && copy?.copy === proof.contents) {
      return broughtOf("back");
    }
    const put = await this.downloads.fetchProven(
      {
        taskId,
        sessionId: itemId,
        copyId: proof.copyId,
        paths: new Set(files.flatMap(({ path }) => path ?? [])),
      },
      (brought) => kept.leaving.putProvenBack(itemId, { brought, files }),
    );
    if (typeof put === "string") {
      return broughtOf(put);
    }
    if (put.kind !== "put-back") {
      return broughtOf(put.kind === "incomplete" ? "gone" : put.kind);
    }
    return (await this.isKeptWhole(of, files)) || put.lost.length > 0
      ? broughtWithout(put.lost)
      : broughtOf("open");
  }

  public async heldByServer(
    orgId: string,
    moves: readonly StorageMoveAggregate[],
  ): Promise<ReadonlySet<string> | null> {
    const copies = await this.copiesOf(
      orgId,
      moves.map(({ itemId }) => itemId),
    );
    if (copies === null) {
      return null;
    }
    const whole = new Set(
      copies.flatMap(({ id, complete }) => (complete ? [id] : [])),
    );
    return new Set(
      moves.flatMap(({ itemId, proof }) =>
        proof !== null && whole.has(proof.copyId) ? [itemId] : [],
      ),
    );
  }

  private async canLetGo(
    { itemId, agentFiles }: StorageMoveAggregate,
    files: ProvenFiles,
  ): Promise<boolean> {
    const { leaving } = this.sessions.kept;
    if (
      agentFiles === "removed" ||
      (await leaving.holds(itemId, files ?? [])) === "nothing"
    ) {
      return false;
    }
    const facts = await leaving.factsOf(itemId);
    return facts?.sharedWith.length === 0;
  }

  private async holdAll(
    { itemId }: StorageMoveAggregate,
    files: ProvenFiles,
  ): Promise<boolean> {
    const held = await this.sessions.kept.leaving.holds(itemId, files ?? []);
    return held === "all";
  }

  private async isKeptWhole(
    of: { sessionId: string; conversationId: string },
    files: NonNullable<ProvenFiles>,
  ): Promise<boolean> {
    const { kept } = this.sessions;
    await kept.refreshed(of);
    return (await kept.leaving.holds(of.sessionId, files)) === "all";
  }

  private sentDatesOf(items: readonly MovableItem[]): SentDates {
    const asked = new Map<string, ReturnType<SentDates>>();
    return (orgId) => {
      const known = asked.get(orgId) ?? this.readSentDates(orgId, items);
      asked.set(orgId, known);
      return known;
    };
  }

  private async readSentDates(
    orgId: string,
    items: readonly MovableItem[],
  ): Promise<ReadonlyMap<string, Date> | null> {
    const copies = await this.copiesOf(
      orgId,
      items.flatMap((item) => (item.orgId === orgId ? [item.itemId] : [])),
    );
    return copies === null
      ? null
      : new Map(copies.map(({ id, updatedAt }) => [id, new Date(updatedAt)]));
  }

  private async copiesOf(
    orgId: string,
    sessionIds: string[],
  ): Promise<readonly ServerConversationCopy[] | null> {
    try {
      const copies = await this.server.conversationCopies({
        orgId,
        sessionIds,
      });
      return copies === "not-offered" ? null : copies;
    } catch (error) {
      if (isServerWide(error)) {
        return null;
      }
      throw error;
    }
  }
}
