import { agentEventOf } from "@repo/core/modules/claude-code/adapters/claude-code/agent-event.mapper";
import { hookFactsOf } from "@repo/core/modules/claude-code/adapters/claude-code/hook-body.mapper";
import { ClaudeAskDomainService } from "@repo/core/modules/claude-code/domain/services/claude-ask/claude-ask.domain-service";
import { ClaudeReportService } from "@repo/core/modules/claude-code/services/claude-report/claude-report.service";
import { describe, expect, it } from "vitest";

const reports = new ClaudeReportService(new ClaudeAskDomainService());

function toolAsks(tool: string): boolean {
  return reports.read("PreToolUse", { tool_name: tool }).facts.asksUser;
}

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
    { hook: "Notification", kind: "permission_prompt", asks: true },
    { hook: "Notification", kind: "elicitation_dialog", asks: true },
    { hook: "Notification", kind: "elicitation_url_dialog", asks: true },
    { hook: "Notification", kind: "agent_needs_input", asks: true },
    { hook: "Notification", kind: "idle_prompt", asks: false },
    { hook: "Notification", kind: "auth_success", asks: false },
  ])(
    "reads the notification $kind as asking: $asks",
    ({ hook, kind, asks }) => {
      const { facts } = reports.read(hook, { notification_type: kind });

      expect(facts.asksUser).toBe(asks);
    },
  );

  it("tells the tool that asks the user from the others", () => {
    expect(toolAsks("AskUserQuestion")).toBe(true);
    expect(toolAsks("Bash")).toBe(false);
  });

  it("tells the notification that waits for the user from the others", () => {
    expect(hookFactsOf({ notification_type: "idle_prompt" }).waitsForUser).toBe(
      true,
    );
    expect(
      hookFactsOf({ notification_type: "auth_success" }).waitsForUser,
    ).toBe(false);
  });
});
