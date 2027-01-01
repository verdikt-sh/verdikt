import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConversationUploadService } from "@repo/core/modules/conversation-upload/conversation-upload.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import type { SendingAnswer } from "@repo/core/modules/storage-move/domain/storage-move/reason-facts.catalog";
import {
  DAY_MS,
  type MovableItem,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type { SendableItems } from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";

const NEW_COPY_EVERY_MS = DAY_MS;

@Injectable()
export class ConversationSendingService implements SendableItems {
  private readonly newCopies = new Map<string, number>();

  public constructor(
    private readonly sessions: SessionService,
    private readonly uploads: CoreConversationUploadService,
    private readonly storage: DeviceStorageService,
    private readonly clock: ClockService,
  ) {}

  public async offers(orgId: string): Promise<boolean> {
    const [sends, beside] = await Promise.all([
      this.storage.sends(orgId, "conversations"),
      this.storage.sendAnswer(orgId, "side"),
    ]);
    return sends && !beside.sends && beside.rule === "choice";
  }

  public sentWhole(): Promise<ReadonlySet<string>> {
    return this.uploads.sentWhole();
  }

  public mayHideSecrets(itemIds: readonly string[]): Promise<boolean> {
    return this.uploads.mayHideSecrets(itemIds);
  }

  public async send(
    { itemId }: MovableItem,
    how: SendingAnswer,
  ): Promise<void> {
    if (how === "missing") {
      const sent = await this.uploads.serverCopyOf(itemId);
      if (sent === null || sent.sessionId === itemId) {
        await this.uploads.sendWhole(itemId, { isNewCopy: false });
      }
      return;
    }
    const at = this.clock.now().getTime();
    const last = this.newCopies.get(itemId) ?? null;
    if (
      (last !== null && Math.abs(at - last) < NEW_COPY_EVERY_MS) ||
      (await this.hasSentMore(itemId))
    ) {
      return;
    }
    this.newCopies.set(itemId, at);
    await this.uploads.sendWhole(itemId, { isNewCopy: true });
  }

  private async hasSentMore(itemId: string): Promise<boolean> {
    const [sent, whose] = await Promise.all([
      this.uploads.serverCopyOf(itemId),
      this.sessions.kept.whoseIs(itemId),
    ]);
    const kept =
      whose === null
        ? null
        : await this.sessions.kept.whole({ ...whose, sessionId: itemId });
    return sent !== null && kept !== null && sent.bytes > kept.bytes;
  }
}
