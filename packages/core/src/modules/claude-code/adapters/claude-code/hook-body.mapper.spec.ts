import { hookFactsOf } from "@repo/core/modules/claude-code/adapters/claude-code/hook-body.mapper";
import { agentEventOf } from "@repo/core/modules/claude-code/adapters/claude-code/hook-event.mapper";
import { describe, expect, it } from "vitest";

describe("what a hook of Claude Code says in the words of Verdikt", () => {
  it.each([
    ["UserPromptSubmit", "prompt-submitted"],
    ["PreToolUse", "tool-started"],
    ["PermissionRequest", "permission-asked"],
    ["Stop", "reply-ended"],
    ["StopFailure", "reply-failed"],
  ])("reads %s as %s", (hook, event) => {
    expect(agentEventOf(hook)).toBe(event);
  });

  it("gives no event for a hook it does not know", () => {
    expect(agentEventOf("CwdChanged")).toBeNull();
  });

  it.each([
    ["permission_prompt", "asks"],
    ["elicitation_dialog", "asks"],
    ["elicitation_url_dialog", "asks"],
    ["agent_needs_input", "asks"],
    ["idle_prompt", "waits"],
    ["auth_success", null],
    ["agent_completed", null],
    [null, null],
  ])("reads the notification %s as %s", (notification, notice) => {
    expect(hookFactsOf({ notification_type: notification }).notice).toBe(
      notice,
    );
  });

  it("tells the tool that asks the user from the others", () => {
    expect(hookFactsOf({ tool_name: "AskUserQuestion" }).asksUser).toBe(true);
    expect(hookFactsOf({ tool_name: "Bash" }).asksUser).toBe(false);
  });
});
