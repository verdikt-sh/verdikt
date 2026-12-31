import type {
  AgentAsk,
  AgentEvent,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { SessionFileWrittenEvent } from "@repo/core/modules/session/domain/session/session-file-written.event";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionPromptSubmittedEvent } from "@repo/core/modules/session/domain/session/session-prompt-submitted.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { SessionReplyFailedEvent } from "@repo/core/modules/session/domain/session/session-reply-failed.event";
import { SessionSubagentEndedEvent } from "@repo/core/modules/session/domain/session/session-subagent-ended.event";
import type { HookFacts } from "@repo/core/modules/session/domain/session/session.types";

export interface HookEventSource {
  taskId: string;
  sessionId: string;
  stepIndex: number | null;
  conversationId: string | null;
}

export type HookEvent =
  | SessionFileWrittenEvent
  | SessionPromptSubmittedEvent
  | SessionReplyEndedEvent
  | SessionReplyFailedEvent
  | SessionSubagentEndedEvent;

export function inputNeededBy(
  asked: AgentAsk | null,
  { taskId, sessionId }: Pick<HookEventSource, "taskId" | "sessionId">,
): SessionInputNeededEvent {
  return new SessionInputNeededEvent(
    taskId,
    sessionId,
    asked?.ask ?? "permission",
    asked?.request ?? "",
  );
}

export function hookEventsOf(
  event: AgentEvent,
  { source, facts }: { source: HookEventSource; facts: HookFacts },
): HookEvent[] {
  const { taskId, sessionId, stepIndex } = source;
  if (event === "tool-ended" && facts.writtenFile !== null) {
    return [new SessionFileWrittenEvent(taskId, sessionId, facts.writtenFile)];
  }
  if (event === "prompt-submitted") {
    return [new SessionPromptSubmittedEvent(taskId, sessionId, stepIndex)];
  }
  if (event === "reply-ended") {
    if (facts.workflowRunning) {
      return [];
    }
    return [
      new SessionReplyEndedEvent(
        taskId,
        sessionId,
        source.conversationId,
        facts.conversationFile,
        facts.lastAssistantMessage,
        stepIndex,
      ),
    ];
  }
  if (event === "subagent-ended") {
    return [new SessionSubagentEndedEvent(taskId, sessionId)];
  }
  if (event === "reply-failed") {
    return [
      new SessionReplyFailedEvent(
        taskId,
        sessionId,
        stepIndex,
        facts.signInCommand,
      ),
    ];
  }
  return [];
}
