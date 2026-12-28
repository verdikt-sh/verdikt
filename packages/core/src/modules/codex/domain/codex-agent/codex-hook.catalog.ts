import type { AgentEvent } from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export const CODEX_PERMISSION_REQUEST = "PermissionRequest";

export const CODEX_QUESTION_TOOL = "request_user_input";

const TOOL_CALLED = "PreToolUse";

export const CODEX_HOOK_EVENTS: ReadonlyMap<string, AgentEvent> = new Map([
  ["SessionStart", "session-started"],
  ["UserPromptSubmit", "prompt-submitted"],
  [CODEX_PERMISSION_REQUEST, "permission-asked"],
  [TOOL_CALLED, "tool-started"],
  ["PostToolUse", "tool-ended"],
  ["SubagentStop", "subagent-ended"],
  ["Stop", "reply-ended"],
  ["Interrupt", "reply-interrupted"],
  ["SessionEnd", "session-ended"],
]);

export const CODEX_HOOK_MATCHERS: ReadonlyMap<string, string> = new Map([
  [TOOL_CALLED, CODEX_QUESTION_TOOL],
]);
