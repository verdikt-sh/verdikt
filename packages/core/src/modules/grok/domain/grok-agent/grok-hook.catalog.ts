import type {
  AgentAsk,
  AgentEvent,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export const GROK_NOTIFICATION = "Notification";

export const GROK_HOOK_EVENTS: ReadonlyMap<string, AgentEvent> = new Map([
  ["SessionStart", "session-started"],
  ["UserPromptSubmit", "prompt-submitted"],
  ["PreToolUse", "tool-started"],
  ["PostToolUse", "tool-ended"],
  ["PostToolUseFailure", "tool-failed"],
  [GROK_NOTIFICATION, "notified"],
  ["SubagentStop", "subagent-ended"],
  ["Stop", "reply-ended"],
  ["StopFailure", "reply-failed"],
  ["StopCancelled", "reply-interrupted"],
  ["SessionEnd", "session-ended"],
]);

export const GROK_SUBAGENT_EVENTS: ReadonlySet<AgentEvent> = new Set([
  "tool-started",
  "tool-ended",
  "tool-failed",
  "permission-asked",
  "answer-asked",
  "subagent-ended",
]);

export const GROK_ASKS: ReadonlyMap<string, AgentAsk["ask"]> = new Map([
  ["permission_prompt", "permission"],
  ["elicitation_dialog", "answer"],
]);
