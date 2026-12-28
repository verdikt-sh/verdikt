import type { AgentEvent } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { eventNamesIn } from "@repo/core/modules/agent-provider/agent-provider.service";

const EVENTS: ReadonlyMap<string, AgentEvent> = new Map([
  ["UserPromptSubmit", "prompt-submitted"],
  ["UserPromptExpansion", "prompt-expanded"],
  ["PreToolUse", "tool-started"],
  ["PostToolUse", "tool-ended"],
  ["PostToolUseFailure", "tool-failed"],
  ["PermissionRequest", "permission-asked"],
  ["Elicitation", "answer-asked"],
  ["Notification", "notified"],
  ["SubagentStop", "subagent-ended"],
  ["Stop", "reply-ended"],
  ["StopFailure", "reply-failed"],
  ["SessionEnd", "session-ended"],
  ["PostModelSwitch", "model-switched"],
]);

export function agentEventOf(event: string): AgentEvent | null {
  return EVENTS.get(event) ?? null;
}

export function claudeEventNamesOf(event: AgentEvent): string[] {
  return eventNamesIn(EVENTS, event);
}
