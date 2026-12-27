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
  type DownloadOf,
} from "@repo/core/modules/conversation-download/adapters/downloaded-conversation/downloaded-conversation.port";
import type {
  ConversationAvailability,
  ConversationDownload,
  NoServerCopy,
} from "@repo/core/modules/conversation-download/domain/conversation-download/conversation-download.types";
import { ServerCopyDomainService } from "@repo/core/modules/conversation-download/domain/services/server-copy/server-copy.domain-service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  isServerWide,
  ServerAppTooOldException,
  ServerSessionEndedException,
  ServerTooOldException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  type ServerConversationCopy,
  ServerService,
} from "@repo/core/modules/server/server.service";
import {
  type ConversationBroughtBack,
  type DownloadedConversations,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { CONVERSATION_COPY_LARGEST_BYTES } from "@repo/server-contract/conversations.contract";

export type { ConversationAvailability, ConversationDownload, NoServerCopy };

const CHUNKS_AT_ONCE = 4;

const ASSEMBLY_TURNS = 2;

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

interface OnServer {
  orgId: string;
  copy: ServerConversationCopy;
}

type Found = OnServer | NoServerCopy;

type Away = "app-outdated" | "server-away" | "server-outdated" | "signed-out";

type Fetched = Away | "corrupted" | "fetched" | "not-kept" | "pruned";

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
  private closed = false;
  private pruning: Promise<void> = Promise.resolve();

  public constructor(
    @Inject(DOWNLOADED_CONVERSATION_PORT)
    private readonly downloads: DownloadedConversationPort,
    private readonly copies: ServerCopyDomainService,
    private readonly server: ServerService,
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
    private readonly sync: SyncService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-download" });
  }

  public onModuleInit(): void {
    this.sessions.showDownloadsOf(this);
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
    const download = this.run(session).finally(() => {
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
    putBack: (from: string) => Promise<void>,
  ): Promise<ConversationBroughtBack> {
    const { sessionId } = session;
    const ended = await this.download(session);
    const file = await this.fileOf(sessionId);
    if (file === null) {
      return BROUGHT_NOTHING[ended];
    }
    await putBack(file);
    await this.downloads.remove(sessionId).catch((error: unknown) => {
      this.logger.warn("a conversation put back was left among the downloads", {
        sessionId,
        err: error,
      });
    });
    return "put-back";
  }

  private async run({
    taskId,
    sessionId,
  }: SessionOfTask): Promise<ConversationDownload> {
    await this.pruning;
    const found =
      (await this.findOnServer(taskId)).get(sessionId) ?? "not-kept";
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
      const downloaded = await this.fetchWhole(of, found);
      await this.downloads.used(sessionId, this.clock.now());
      return downloaded;
    } catch (error) {
      await this.downloads.discardChunks(of).catch(() => undefined);
      throw error;
    } finally {
      await this.prune();
    }
  }

  private async fetchWhole(
    of: DownloadOf,
    onServer: OnServer,
  ): Promise<ConversationDownload> {
    for (let turn = 0; turn < ASSEMBLY_TURNS; turn += 1) {
      const fetched = await this.fetchMissing(of, onServer);
      if (fetched !== "fetched") {
        return fetched;
      }
      const assembled = await this.downloads.assemble(of, onServer.copy);
      if (assembled === "assembled") {
        return "downloaded";
      }
      if (assembled === "other-size") {
        break;
      }
    }
    return this.corrupted(of);
  }

  private async fetchMissing(
    of: DownloadOf,
    { orgId, copy }: OnServer,
  ): Promise<Fetched | "interrupted"> {
    const held = await this.downloads.heldChunks(of);
    const missing = Array.from({ length: copy.chunks }, (_, seq) => seq).filter(
      (seq) => !held.has(seq),
    );
    for (let from = 0; from < missing.length; from += CHUNKS_AT_ONCE) {
      if (this.closed) {
        return "interrupted";
      }
      const fetched = await Promise.all(
        missing
          .slice(from, from + CHUNKS_AT_ONCE)
          .map((seq) => this.fetch(of, { orgId, seq })),
      );
      const failed = fetched.find((each) => each !== "fetched") ?? null;
      if (failed !== null) {
        return failed;
      }
    }
    return "fetched";
  }

  private async fetch(
    of: DownloadOf,
    { orgId, seq }: { orgId: string; seq: number },
  ): Promise<Fetched> {
    try {
      const chunk = await this.server.readConversationChunk({
        orgId,
        copyId: of.copyId,
        seq,
      });
      if (typeof chunk === "string") {
        return chunk === "copy-gone" ? "not-kept" : "pruned";
      }
      return (await this.downloads.addChunk(of, { seq, ...chunk }))
        ? "fetched"
        : this.corrupted(of);
    } catch (error) {
      if (!isServerWide(error)) {
        throw error;
      }
      return this.away(error);
    }
  }

  private away(error: unknown): Away {
    this.logger.info("a conversation download waits for the server", {
      err: error,
    });
    if (error instanceof ServerSessionEndedException) {
      return "signed-out";
    }
    if (error instanceof ServerAppTooOldException) {
      return "app-outdated";
    }
    return error instanceof ServerTooOldException
      ? "server-outdated"
      : "server-away";
  }

  private corrupted(of: DownloadOf): "corrupted" {
    this.logger.warn("a downloaded conversation is not what the server lists", {
      ...of,
    });
    return "corrupted";
  }

  private async findOnServer(
    taskId: string,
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
              { conversationId, largestBytes: CONVERSATION_COPY_LARGEST_BYTES },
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
      return this.away(error);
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
        busy: new Set(this.running.keys()),
      });
    } catch (error) {
      this.logger.warn("the downloaded conversations could not be pruned", {
        err: error,
      });
    }
  }
}
