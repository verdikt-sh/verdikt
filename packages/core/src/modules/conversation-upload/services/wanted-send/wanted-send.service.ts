import { Injectable } from "@nestjs/common";
import type { ConversationUploadOwner } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import type { PastTurn } from "@repo/core/modules/conversation-upload/domain/services/past-pace/past-pace.domain-service";
import type { PastConversation } from "@repo/core/modules/conversation-upload/services/conversation-past/conversation-past.service";
import { PastSendService } from "@repo/core/modules/conversation-upload/services/past-send/past-send.service";

export interface WantedConversation {
  orgId: string;
  conversation: PastConversation;
  isNewCopy: boolean;
}

@Injectable()
export class WantedSendService {
  private readonly wanted = new Map<string, WantedConversation>();

  public constructor(private readonly pasts: PastSendService) {}

  public want(wanted: WantedConversation): void {
    const { sessionId } = wanted.conversation;
    const isNewCopy =
      wanted.isNewCopy || this.wanted.get(sessionId)?.isNewCopy === true;
    this.wanted.set(sessionId, { ...wanted, isNewCopy });
  }

  public async send(
    owner: ConversationUploadOwner,
    turn: PastTurn,
  ): Promise<"done" | "more"> {
    for (const [sessionId, wanted] of this.wanted) {
      if (wanted.orgId !== owner.orgId) {
        continue;
      }
      if (turn.isClosed() || turn.isInterrupted()) {
        return "more";
      }
      if (wanted.isNewCopy) {
        await this.pasts.startAgain(owner, wanted.conversation);
        this.wanted.set(sessionId, { ...wanted, isNewCopy: false });
      }
      const sent = await this.pasts.sendOne(owner, {
        conversation: wanted.conversation,
        turn,
      });
      if (sent === "stop") {
        return "done";
      }
      if (sent === "paused") {
        return "more";
      }
      this.wanted.delete(sessionId);
    }
    return "done";
  }
}
