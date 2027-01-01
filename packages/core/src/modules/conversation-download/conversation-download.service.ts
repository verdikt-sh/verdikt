import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DOWNLOADED_CONVERSATION_PORT,
  type DownloadedConversationPort,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.port";
import type {
  ConversationAvailability,
  ConversationDownload,
  NoServerCopy,
} from "@repo/core/modules/conversation-download/domain/conversation-download/conversation-download.types";
import { ServerCopyDomainService } from "@repo/core/modules/conversation-download/domain/services/server-copy/server-copy.domain-service";
import { BesideDownloadService } from "@repo/core/modules/conversation-download/services/beside-download/beside-download.service";
import {
  type Away,
  CopyFetchService,
  type CopyOnServer,
} from "@repo/core/modules/conversation-download/services/copy-fetch/copy-fetch.service";
import { CoreConversationUploadService } from "@repo/core/modules/conversation-upload/conversation-upload.service";
import {
  DeviceStorageService,
  type ListedItem,
  listedItem,
  type RemoveOne,
} from "@repo/core/modules/device-storage/device-storage.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { isServerWide } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  type ServerConversationCopy,
  ServerService,
} from "@repo/core/modules/server/server.service";
import type { BroughtConversation } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  type ConversationBroughtBack,
  type DownloadedConversations,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { CONVERSATION_COPY_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";

export type { ConversationAvailability, ConversationDownload, NoServerCopy };

const BROUGHT_NOTHING: Record<
  ConversationDownload,
  "gone" | "outdated" | "unreachable"
> = {
  "app-outdated": "outdated",
  corrupted: "unreachable",
  downloaded: "unreachable",
  interrupted: "unreachable",
  "not-kept": "gone",
  "not-shared": "gone",
  pruned: "gone",
  "server-away": "unreachable",
  "server-outdated": "outdated",
  "signed-out": "unreachable",
  "too-large": "gone",
};

export interface SessionOfTask {
  taskId: string;
  sessionId: string;
}

export interface ProvenCopy extends SessionOfTask {
  copyId: string;
  paths: ReadonlySet<string>;
}

export type NotFetched = "damaged" | "gone" | "outdated" | "unreachable";

interface CopyChoice {
  preferredId: string | null;
  onlyId: string | null;
}

const ANY_COPY: CopyChoice = { preferredId: null, onlyId: null };

type Found = CopyOnServer | NoServerCopy;

@Injectable()
export class ConversationDownloadService
  implements
    DownloadedConversations,
    OnModuleInit,
    OnApplicationBootstrap,
    BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly running = new Map<string, Promise<ConversationDownload>>();
  private readonly bringing = new Set<string>();
  private closed = false;
  private pruning: Promise<void> = Promise.resolve();

  public constructor(
    @Inject(DOWNLOADED_CONVERSATION_PORT)
    private readonly downloads: DownloadedConversationPort,
    private readonly copies: ServerCopyDomainService,
    private readonly beside: BesideDownloadService,
    private readonly fetching: CopyFetchService,
    private readonly uploads: CoreConversationUploadService,
    private readonly server: ServerService,
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
    private readonly sync: SyncService,
    private readonly clock: ClockService,
    private readonly storage: DeviceStorageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-download" });
  }

  public onModuleInit(): void {
    this.sessions.showDownloadsOf(this);
    this.storage.registerListed({
      name: "conversations",
      isSlow: false,
      items: () => this.stored(),
      remove: () => this.removal(),
    });
  }

  public onApplicationBootstrap(): void {
    void this.prune();
  }

  public beforeApplicationShutdown(): void {
    this.closed = true;
  }

  public async availabilityOf(
    taskId: string,
  ): Promise<ReadonlyMap<string, ConversationAvailability>> {
    const found = await this.findOnServer(taskId);
    return new Map(
      [...found].map(([sessionId, onServer]) => [
        sessionId,
        this.shown(onServer),
      ]),
    );
  }

  public downloadedAmong(
    sessionIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    return this.downloads.among(sessionIds);
  }

  public download(session: SessionOfTask): Promise<ConversationDownload> {
    const { sessionId } = session;
    const running = this.running.get(sessionId) ?? null;
    if (running !== null) {
      return running;
    }
    return this.begun(session, null);
  }

  private begun(
    session: SessionOfTask,
    onlyId: string | null,
  ): Promise<ConversationDownload> {
    const { sessionId } = session;
    const download = this.run(session, onlyId).finally(() => {
      this.running.delete(sessionId);
    });
    this.running.set(sessionId, download);
    return download;
  }

  public async fileOf(sessionId: string): Promise<string | null> {
    const found = await this.downloads.find(sessionId);
    if (found === null) {
      return null;
    }
    await this.downloads.used(sessionId, this.clock.now());
    return found.file;
  }

  public async bringBack(
    session: SessionOfTask,
    putBack: (
      brought: BroughtConversation,
    ) => Promise<"put-back" | "incomplete">,
  ): Promise<ConversationBroughtBack> {
    this.bringing.add(session.sessionId);
    try {
      return await this.bringBackNow(session, putBack);
    } finally {
      this.bringing.delete(session.sessionId);
    }
  }

  public async fetchProven<Result>(
    copy: ProvenCopy,
    use: (brought: BroughtConversation) => Promise<Result>,
  ): Promise<Result | NotFetched> {
    const { sessionId } = copy;
    this.bringing.add(sessionId);
    try {
      return await this.fetchProvenNow(copy, use);
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      return BROUGHT_NOTHING[this.fetching.away(error)];
    } finally {
      this.bringing.delete(sessionId);
    }
  }

  private async fetchProvenNow<Result>(
    { copyId, paths, ...session }: ProvenCopy,
    use: (brought: BroughtConversation) => Promise<Result>,
  ): Promise<Result | NotFetched> {
    const { taskId, sessionId } = session;
    for (
      let other = this.running.get(sessionId);
      other !== undefined;
      other = this.running.get(sessionId)
    ) {
      await other.catch(() => null);
    }
    const ended = await this.begun(session, copyId);
    if (ended !== "downloaded") {
      return ended === "corrupted" ? "damaged" : BROUGHT_NOTHING[ended];
    }
    const found = await this.downloads.find(sessionId);
    const owner = await this.tasks.sharedOwnerOf(taskId);
    if (found?.copyId !== copyId || owner === null) {
      return "unreachable";
    }
    const { files, damaged } = await this.beside.fetchProven(
      { orgId: owner.orgId, of: { sessionId, copyId } },
      paths,
    );
    if (damaged.length > 0) {
      return "damaged";
    }
    const used = await use({ file: found.file, beside: files });
    await this.forget(sessionId);
    return used;
  }

  private async forget(sessionId: string): Promise<void> {
    await this.downloads.remove(sessionId).catch((error: unknown) => {
      this.logger.warn("a conversation put back was left among the downloads", {
        sessionId,
        err: error,
      });
    });
  }

  private async bringBackNow(
    session: SessionOfTask,
    putBack: (
      brought: BroughtConversation,
    ) => Promise<"put-back" | "incomplete">,
  ): Promise<ConversationBroughtBack> {
    const { taskId, sessionId } = session;
    const ended = await this.download(session);
    const file = await this.fileOf(sessionId);
    const copyId = (await this.downloads.find(sessionId))?.copyId ?? null;
    const owner = await this.tasks.sharedOwnerOf(taskId);
    if (file === null || copyId === null || owner === null) {
      return BROUGHT_NOTHING[ended];
    }
    const beside =
      (await this.beside.fetch({
        orgId: owner.orgId,
        of: { sessionId, copyId },
      })) ?? ((await this.hasNoneBeside(sessionId, copyId)) ? [] : null);
    if (beside === null) {
      return "unreachable";
    }
    if ((await putBack({ file, beside })) === "incomplete") {
      return "gone";
    }
    await this.forget(sessionId);
    return "put-back";
  }

  private async hasNoneBeside(
    sessionId: string,
    copyId: string,
  ): Promise<boolean> {
    const sent = await this.uploads.serverCopyOf(sessionId);
    return (
      sent?.copyId === copyId &&
      !sent.beside.some(({ state }) => state === "sent")
    );
  }

  private async stored(): Promise<ListedItem[]> {
    const stored = await this.sessions.storage.conversations(
      await this.downloads.sizes(),
    );
    return stored.map(({ sessionId, taskId, title, bytes, lastActiveAt }) =>
      listedItem({
        id: sessionId,
        name: title ?? sessionId,
        bytes,
        taskId,
        writtenAt: lastActiveAt,
      }),
    );
  }

  private removal(): Promise<RemoveOne> {
    return Promise.resolve(async ({ id }) => {
      if (this.running.has(id)) {
        return false;
      }
      const dropped = await this.sessions.storage.dropCopies([id]);
      const isDownloaded = (await this.downloads.among([id])).has(id);
      if (isDownloaded) {
        await this.downloads.remove(id);
      }
      return isDownloaded || dropped.length > 0;
    });
  }

  private async run(
    { taskId, sessionId }: SessionOfTask,
    onlyId: string | null,
  ): Promise<ConversationDownload> {
    await this.pruning;
    const sent = await this.uploads.serverCopyOf(sessionId);
    const preferredId = sent?.hasReachedEnd === true ? sent.copyId : null;
    const found =
      (await this.findOnServer(taskId, { preferredId, onlyId })).get(
        sessionId,
      ) ?? "not-kept";
    if (typeof found === "string") {
      return found;
    }
    const { copy } = found;
    const kept = await this.downloads.find(sessionId);
    if (kept?.copyId === copy.id && kept.bytes === copy.bytes) {
      await this.downloads.used(sessionId, this.clock.now());
      return "downloaded";
    }
    const of = { sessionId, copyId: copy.id };
    try {
      const downloaded = await this.fetching.fetchWhole(of, {
        onServer: found,
        isClosed: () => this.closed,
      });
      await this.downloads.used(sessionId, this.clock.now());
      return downloaded;
    } catch (error) {
      await this.downloads.discardChunks(of).catch(() => undefined);
      throw error;
    } finally {
      await this.prune();
    }
  }

  private async findOnServer(
    taskId: string,
    choice: CopyChoice = ANY_COPY,
  ): Promise<ReadonlyMap<string, Found>> {
    const conversations = await this.sessions.conversationsOf(taskId);
    const found = new Map<string, Found>();
    if (conversations.length === 0) {
      return found;
    }
    const owner = await this.tasks.sharedOwnerOf(taskId);
    if (
      owner === null ||
      (await this.server.membership(owner.orgId)) === null
    ) {
      const why =
        owner !== null && (await this.sync.isAttached(owner.orgId))
          ? "signed-out"
          : "not-shared";
      conversations.forEach(({ sessionId }) => found.set(sessionId, why));
      return found;
    }
    const { orgId } = owner;
    const copies = await this.listed(
      orgId,
      conversations.map(({ sessionId }) => sessionId),
    );
    for (const { sessionId, conversationId } of conversations) {
      const copy =
        typeof copies === "string"
          ? copies
          : this.copies.of(
              {
                conversationId,
                largestBytes: CONVERSATION_COPY_LARGEST_BYTES,
                ...choice,
              },
              copies,
            );
      found.set(sessionId, typeof copy === "string" ? copy : { orgId, copy });
    }
    return found;
  }

  private async listed(
    orgId: string,
    sessionIds: readonly string[],
  ): Promise<readonly ServerConversationCopy[] | Away> {
    try {
      const copies = await this.server.conversationCopies({
        orgId,
        sessionIds,
      });
      return copies === "not-offered" ? "server-outdated" : copies;
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      return this.fetching.away(error);
    }
  }

  private shown(found: Found): ConversationAvailability {
    return typeof found === "string"
      ? { kind: found }
      : {
          kind: "available",
          bytes: found.copy.bytes,
          updatedAt: new Date(found.copy.updatedAt),
        };
  }

  private prune(): Promise<void> {
    this.pruning = this.pruning.then(() => this.pruneNow());
    return this.pruning;
  }

  private async pruneNow(): Promise<void> {
    try {
      await this.downloads.prune({
        at: this.clock.now(),
        busy: new Set([...this.running.keys(), ...this.bringing]),
      });
    } catch (error) {
      this.logger.warn("the downloaded conversations could not be pruned", {
        err: error,
      });
    }
  }
}
