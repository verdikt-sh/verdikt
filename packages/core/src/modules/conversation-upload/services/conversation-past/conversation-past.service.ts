import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { OwedQueue } from "@repo/core/libs/async/owed-queue";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  CONVERSATION_FILE_PORT,
  type ConversationFilePort,
} from "@repo/core/modules/conversation-upload/adapters/conversation-file/conversation-file.port";
import type { ConversationUploadOwner } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";

export interface PastConversation {
  sessionId: string;
  taskId: string;
  conversationId: string;
  file: string;
}

@Injectable()
export class ConversationPastService {
  private readonly pasts: OwedQueue<ConversationUploadOwner, PastConversation>;

  public constructor(
    storage: DeviceStorageService,
    private readonly tasks: TaskService,
    private readonly sessions: SessionService,
    @Inject(CONVERSATION_FILE_PORT)
    private readonly files: ConversationFilePort,
    private readonly config: CoreConfigService,
  ) {
    this.pasts = new OwedQueue({
      keyOf: ({ orgId, owner }) => `${orgId}/${owner}`,
      asked: ({ orgId }) => storage.pastOwed(orgId, "conversations"),
      list: (owner) => this.listOf(owner),
      done: ({ orgId }, asked) =>
        storage.pastSent({ orgId, kind: "conversations", asked }),
    });
  }

  public next(
    owner: ConversationUploadOwner,
  ): Promise<PastConversation | null> {
    return this.pasts.next(owner);
  }

  public settled(owner: ConversationUploadOwner): void {
    this.pasts.settled(owner);
  }

  public failed(owner: ConversationUploadOwner): void {
    this.pasts.failed(owner);
  }

  public async readable(
    conversation: PastConversation,
  ): Promise<string | null> {
    if ((await this.files.size(conversation.file)) !== null) {
      return conversation.file;
    }
    const { conversationId, sessionId } = conversation;
    const file = this.unpackedFileOf(conversation);
    if ((await this.files.size(file)) !== null) {
      return file;
    }
    return (await this.sessions
      .conversationHistory()
      .unpackKept(sessionId, { conversationId, file }))
      ? file
      : null;
  }

  public async isAhead(
    file: string,
    { offset, pendingEnd }: { offset: number; pendingEnd: number | null },
  ): Promise<boolean> {
    const size = (await this.files.size(file)) ?? 0;
    return size > offset && size >= (pendingEnd ?? offset);
  }

  public removeUnpacked(conversation: PastConversation): Promise<void> {
    return this.files.remove(this.unpackedFileOf(conversation));
  }

  public async removeEveryUnpacked(): Promise<void> {
    if (this.config.hasDataFolder()) {
      await this.files.remove(this.unpackedFolder());
    }
  }

  private unpackedFolder(): string {
    return this.config.dataPath("conversations-to-send");
  }

  private unpackedFileOf({
    sessionId,
    conversationId,
  }: PastConversation): string {
    return join(this.unpackedFolder(), `${sessionId}-${conversationId}.jsonl`);
  }

  private async listOf({
    orgId,
    owner,
  }: ConversationUploadOwner): Promise<PastConversation[]> {
    const mine = (await this.tasks.owners()).filter(
      (task) => task.orgId === orgId && task.owner === owner,
    );
    return this.sessions
      .conversationHistory()
      .ofTasks(mine.map(({ taskId }) => taskId));
  }
}
