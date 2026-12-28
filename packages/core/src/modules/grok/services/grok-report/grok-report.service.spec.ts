import { GrokReportService } from "@repo/core/modules/grok/services/grok-report/grok-report.service";
import { describe, expect, it } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const CHILD = "7a1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

const reports = new GrokReportService();

describe("GrokReportService", () => {
  it.each([
    { told: "SessionStart", body: {}, event: "session-started" },
    { told: "UserPromptSubmit", body: {}, event: "prompt-submitted" },
    { told: "PreToolUse", body: {}, event: "tool-started" },
    { told: "PostToolUse", body: {}, event: "tool-ended" },
    { told: "PostToolUseFailure", body: {}, event: "tool-failed" },
    {
      told: "Notification",
      body: { notification_type: "permission_prompt" },
      event: "permission-asked",
    },
    {
      told: "Notification",
      body: { notification_type: "elicitation_dialog" },
      event: "answer-asked",
    },
    {
      told: "Notification",
      body: { notification_type: "idle_prompt" },
      event: "notified",
    },
    { told: "Stop", body: {}, event: "reply-ended" },
    { told: "Stop", body: { reason: "shutdown" }, event: null },
    { told: "StopFailure", body: {}, event: "reply-failed" },
    { told: "StopCancelled", body: {}, event: "reply-interrupted" },
    { told: "SessionEnd", body: {}, event: "session-ended" },
    { told: "Unheard", body: {}, event: null },
  ])("reads $told with $body as $event", ({ told, body, event }) => {
    expect(reports.read(told, body).event).toBe(event);
  });

  it("asks nothing of the user in a notification that only tells", () => {
    const { ask, facts } = reports.read("Notification", {
      notification_type: "idle_prompt",
    });

    expect(ask).toBeNull();
    expect(facts).toMatchObject({ asksUser: false, waitsForUser: true });
  });

  it("gives the conversation, its file, and the file a tool wrote", () => {
    expect(
      reports.read("PostToolUse", {
        session_id: CONVERSATION,
        transcript_path: "/home/ada/.grok/a.jsonl",
        tool_name: "search_replace",
        tool_use_id: "call-1",
        tool_input: { file_path: "/work/repo/a.ts" },
      }).facts,
    ).toMatchObject({
      conversationId: CONVERSATION,
      conversationFile: "/home/ada/.grok/a.jsonl",
      toolUseId: "call-1",
      writtenFile: "/work/repo/a.ts",
      agentId: null,
    });
  });

  it.each([
    { tool_name: "read_file", tool_input: { file_path: "/work/a.ts" } },
    { tool_name: "write", tool_input: { file_path: "a.ts" } },
    { tool_name: "write", tool_input: {} },
  ])("sees no written file in %j", (body) => {
    expect(reports.read("PostToolUse", body).facts.writtenFile).toBeNull();
  });

  it.each([
    ["PostToolUse", "tool-ended"],
    ["SubagentStop", "subagent-ended"],
    ["UserPromptSubmit", null],
    ["Stop", null],
    ["SessionEnd", null],
  ])(
    "reads %s of a subagent as %s, and never takes its conversation for the one of the session",
    (told, event) => {
      const report = reports.read(told, {
        session_id: CHILD,
        agent_type: "explore",
        transcript_path: "/home/ada/.grok/child.jsonl",
      });

      expect(report.event).toBe(event);
      expect(report.facts).toMatchObject({
        conversationId: null,
        conversationFile: null,
        agentId: CHILD,
      });
    },
  );

  it("gives the last message of a reply that ends, and says when work goes on behind it", () => {
    expect(
      reports.read("Stop", {
        last_assistant_message: "Done.",
        backgroundTasks: [{ status: "running" }],
      }).stop,
    ).toEqual({ lastMessage: "Done.", waitsOnWork: true });
    expect(
      reports.read("Stop", { backgroundTasks: [{ status: "completed" }] }).stop,
    ).toEqual({ lastMessage: null, waitsOnWork: false });
  });

  it.each([null, "text", 3, { session_id: 4, tool_name: {} }])(
    "reads no fact from %j",
    (body) => {
      expect(reports.read("PostToolUse", body).facts).toMatchObject({
        conversationId: null,
        toolName: null,
      });
    },
  );

  it.each([
    ["/tdd the login", ["tdd"]],
    ["/tools:ask", ["tools:ask"]],
    ["Fix it with /tdd", []],
    ["/usr/bin is full", []],
  ])("reads the skill %j calls", (prompt, typedSkills) => {
    expect(
      reports.read("UserPromptSubmit", { prompt }).facts.typedSkills,
    ).toEqual(typedSkills);
  });
});
