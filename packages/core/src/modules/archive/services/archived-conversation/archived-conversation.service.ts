import { Injectable } from "@nestjs/common";
import type { ReadArchivedConversationResponseDto } from "@repo/core/modules/archive/queries/read-archived-conversation/read-archived-conversation.response.dto";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SessionService } from "@repo/core/modules/session/session.service";

@Injectable()
export class ArchivedConversationService {
  public constructor(
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
  ) {}

  public async read(
    sessionId: string,
  ): Promise<ReadArchivedConversationResponseDto | null> {
    const conversation = await this.sessions.conversationOf(sessionId);
    return conversation === null
      ? null
      : {
          whole: conversation.whole,
          messages: conversation.messages.flatMap(({ from, text }) => {
            const said =
              from === "assistant" ? this.flows.withoutStepMarker(text) : text;
            return said === "" ? [] : [{ from, text: said }];
          }),
        };
  }
}
