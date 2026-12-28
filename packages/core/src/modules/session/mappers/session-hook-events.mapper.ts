import { SessionFileWrittenEvent } from "@repo/core/modules/session/domain/session/session-file-written.event";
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

export function hookEventsOf(
  event: string,
  { source, facts }: { source: HookEventSource; facts: HookFacts },
): HookEvent[] {
  const { taskId, sessionId, stepIndex } = source;
  if (event === "PostToolUse" && facts.writtenFile !== null) {
    return [new SessionFileWrittenEvent(taskId, sessionId, facts.writtenFile)];
  }
  if (event === "UserPromptSubmit") {
    return [new SessionPromptSubmittedEvent(taskId, sessionId, stepIndex)];
  }
  if (event === "Stop") {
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
  if (event === "SubagentStop") {
    return [new SessionSubagentEndedEvent(taskId, sessionId)];
  }
  if (event === "StopFailure") {
    return [new SessionReplyFailedEvent(taskId, sessionId, stepIndex)];
  }
  return [];
}
