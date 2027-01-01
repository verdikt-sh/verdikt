import { Injectable } from "@nestjs/common";
import type { ListConversationsHereResponseDto } from "@repo/core/modules/archive/queries/list-conversations-here/list-conversations-here.response.dto";
import type { ListServerConversationsResponseDto } from "@repo/core/modules/archive/queries/list-server-conversations/list-server-conversations.response.dto";
import type { ReadArchivedConversationResponseDto } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.response.dto";
import {
  type ConversationDownload,
  ConversationDownloadService,
  type SessionOfTask,
} from "@repo/core/modules/conversation-download/conversation-download.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  type SessionConversationView,
  type SessionRecordView,
  SessionService,
} from "@repo/core/modules/session/session.service";
import { StorageMoveService } from "@repo/core/modules/storage-move/storage-move.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@Injectable()
export class ArchivedConversationService {
  public constructor(
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
    private readonly downloads: ConversationDownloadService,
    private readonly tasks: TaskService,
    private readonly sync: SyncService,
    private readonly moves: StorageMoveService,
  ) {}

  public async read(
    sessionId: string,
  ): Promise<ReadArchivedConversationResponseDto | null> {
    const own = await this.sessions.conversationOf(sessionId);
    if (own !== null) {
      return this.shown(own);
    }
    const file = await this.downloads.fileOf(sessionId);
    const downloaded =
      file === null
        ? null
        : await this.sessions.conversationIn(sessionId, file);
    return downloaded === null ? null : this.shown(downloaded);
  }

  public async recordsOf(taskId: string): Promise<SessionRecordView[]> {
    return this.withDownloads(await this.sessions.recordsOf(taskId));
  }

  public async here(): Promise<ListConversationsHereResponseDto> {
    const { taskIds, flows, tools } = await this.flows.conversations();
    const records = await this.withDownloads(
      await this.sessions.archivedRecords([...taskIds]),
    );
    const sessions = new Set(
      records.flatMap(({ id, hasConversation }) =>
        hasConversation ? [id] : [],
      ),
    );
    return {
      sessions: [...sessions],
      conversationTasks: [...flows, ...tools].flatMap(({ taskId, sessionId }) =>
        sessions.has(sessionId) ? [taskId] : [],
      ),
    };
  }

  public async onServer(
    taskId: string,
  ): Promise<ListServerConversationsResponseDto> {
    const [found, orgId] = await Promise.all([
      this.downloads.availabilityOf(taskId),
      this.organisationOf(taskId),
    ]);
    return {
      orgId,
      conversations: [...found].map(([sessionId, { kind }]) => ({
        sessionId,
        state: kind,
      })),
    };
  }

  public async download(session: SessionOfTask): Promise<ConversationDownload> {
    const { sessionId } = session;
    if (await this.moves.isMoved(sessionId)) {
      const { brought } = await this.moves.bringSessionBack(sessionId);
      if (brought === "back" || brought === "partly") {
        return "downloaded";
      }
    }
    return this.downloads.download(session);
  }

  private async withDownloads(
    records: readonly SessionRecordView[],
  ): Promise<SessionRecordView[]> {
    const downloaded = await this.downloads.downloadedAmong(
      records.flatMap(({ id, hasConversation }) =>
        hasConversation ? [] : [id],
      ),
    );
    return records.map((record) => ({
      ...record,
      hasConversation: record.hasConversation || downloaded.has(record.id),
    }));
  }

  private async organisationOf(taskId: string): Promise<string | null> {
    const owner = await this.tasks.sharedOwnerOf(taskId);
    return owner !== null && (await this.sync.isAttached(owner.orgId))
      ? owner.orgId
      : null;
  }

  private shown({
    messages,
    whole,
  }: SessionConversationView): ReadArchivedConversationResponseDto {
    return {
      whole,
      messages: messages.flatMap(({ from, text }) => {
        const said =
          from === "assistant" ? this.flows.withoutStepMarker(text) : text;
        return said === "" ? [] : [{ from, text: said }];
      }),
    };
  }
}
