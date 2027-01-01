import { Inject, Injectable } from "@nestjs/common";
import { OwedQueue } from "@repo/core/libs/async/owed-queue";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import type { ConversationUploadOwner } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";

@Injectable()
export class SidePastService {
  private readonly pasts: OwedQueue<ConversationUploadOwner, string>;

  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    storage: DeviceStorageService,
  ) {
    this.pasts = new OwedQueue({
      keyOf: ({ orgId, owner }) => `${orgId}/${owner}`,
      asked: ({ orgId }) => storage.pastOwed(orgId, "side"),
      list: (owner) => this.listOf(owner),
      done: ({ orgId }, asked) =>
        storage.pastSent({ orgId, kind: "side", asked }),
    });
  }

  public next(owner: ConversationUploadOwner): Promise<string | null> {
    return this.pasts.next(owner);
  }

  public settled(owner: ConversationUploadOwner): void {
    this.pasts.settled(owner);
  }

  public failed(owner: ConversationUploadOwner): void {
    this.pasts.failed(owner);
  }

  private async listOf(owner: ConversationUploadOwner): Promise<string[]> {
    return (await this.uploads.findAll())
      .filter((upload) => upload.belongsTo(owner) && upload.takesSides)
      .toSorted(
        (one, other) => other.updatedAt.getTime() - one.updatedAt.getTime(),
      )
      .map(({ id }) => id);
  }
}
