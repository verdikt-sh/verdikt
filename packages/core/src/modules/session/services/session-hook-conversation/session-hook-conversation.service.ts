import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type {
  AgentEvent,
  AgentSessions,
  HookFacts,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionConversationLeftEvent } from "@repo/core/modules/session/domain/session/session-conversation-left.event";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionUsageService } from "@repo/core/modules/session/services/session-usage/session-usage.service";
import {
  type QueuedSession,
  SessionWriteService,
} from "@repo/core/modules/session/services/session-write/session-write.service";

export interface FollowedStart {
  taskId: string;
  agent: Pick<AgentSessions, "conversation"> | null;
  goesOn: boolean;
  reportedConversationId: string | null;
  conversationId: string | null;
}

interface HeardReport {
  queued: QueuedSession;
  start: FollowedStart;
  read: { event: AgentEvent; facts: HookFacts };
}

@Injectable()
export class SessionHookConversationService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly writer: SessionWriteService,
    private readonly events: EventBus,
    private readonly conversations: SessionConversationService,
    private readonly usage: SessionUsageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-hooks" });
  }

  public async heard({
    queued,
    start,
    read: { event, facts },
  }: HeardReport): Promise<void> {
    const conversation = start.agent?.conversation ?? null;
    if (
      facts.conversationId !== null &&
      facts.conversationId !== start.reportedConversationId
    ) {
      start.reportedConversationId = facts.conversationId;
      await this.follow({
        queued,
        start,
        conversationId: facts.conversationId,
      });
    }
    if (conversation === null) {
      return;
    }
    if (facts.conversationId !== null && facts.conversationFile !== null) {
      await this.conversations.located(queued, {
        taskId: start.taskId,
        place: {
          conversationId: facts.conversationId,
          file: facts.conversationFile,
        },
        conversation,
      });
    }
    void this.usage.heard(queued.sessionId, {
      event,
      file: facts.conversationFile,
      taskId: start.taskId,
      conversation,
      goesOn: start.goesOn,
    });
  }

  private async follow({
    queued,
    start,
    conversationId,
  }: {
    queued: QueuedSession;
    start: FollowedStart;
    conversationId: string;
  }): Promise<void> {
    try {
      const left: SessionConversationLeftEvent[] = [];
      await this.writer.write(queued, (session, at) => {
        const { conversationId: earlier, conversationFile } = session;
        const moved = session.converse(conversationId, at);
        if (moved && conversationFile !== null) {
          left.push(
            new SessionConversationLeftEvent(
              start.taskId,
              queued.sessionId,
              earlier,
              conversationFile,
            ),
          );
        }
        return moved;
      });
      start.conversationId = conversationId;
      this.events.publishAll(left);
    } catch (error) {
      this.logger.warn("the conversation a session moved to was not kept", {
        sessionId: queued.sessionId,
        err: error,
      });
    }
  }
}
