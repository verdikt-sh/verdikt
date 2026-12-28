import { CodexReportService } from "@repo/core/modules/codex/services/codex-report/codex-report.service";
import { describe, expect, it } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

const reports = new CodexReportService();

describe("CodexReportService", () => {
  it("learns the conversation and its file from the start of a session", () => {
    expect(
      reports.read("SessionStart", {
        session_id: CONVERSATION,
        transcript_path: "/home/ada/.codex/sessions/a.jsonl",
      }),
    ).toMatchObject({
      facts: {
        conversationId: CONVERSATION,
        conversationFile: "/home/ada/.codex/sessions/a.jsonl",
      },
      ask: null,
    });
  });

  it.each([
    { command: "pnpm install\n  --offline" },
    { command: ["pnpm", "install", "--offline"] },
  ])("names the tool and the command of a permission it asks", (toolInput) => {
    expect(
      reports.read("PermissionRequest", {
        tool_name: "shell",
        tool_input: toolInput,
      }).ask,
    ).toEqual({ ask: "permission", request: "shell: pnpm install --offline" });
  });

  it.each([
    ["UserPromptSubmit", "prompt-submitted"],
    ["PermissionRequest", "permission-asked"],
    ["PostToolUse", "tool-ended"],
    ["Stop", "reply-ended"],
    ["Interrupt", "reply-interrupted"],
    ["SessionStart", "session-started"],
    ["Unheard", null],
  ])("reads %s as %s", (told, event) => {
    expect(reports.read(told, {}).event).toBe(event);
  });

  it("gives the last message of a reply that ends", () => {
    expect(
      reports.read("Stop", { last_assistant_message: "Done." }).stop,
    ).toEqual({ lastMessage: "Done.", waitsOnWork: false });
  });

  it.each([null, "text", 3, { session_id: 4, tool_name: {} }])(
    "reads no fact from %j",
    (body) => {
      const { facts, ask } = reports.read("PermissionRequest", body);

      expect(facts).toMatchObject({ conversationId: null, toolName: null });
      expect(ask).toEqual({ ask: "permission", request: "" });
    },
  );

  it.each([
    ["$tdd the login", ["tdd"]],
    ["Fix it with $tools:ask, then $tdd. Then $tdd", ["tools:ask", "tdd"]],
    ["/tdd costs 5$ or a$b, in $$", []],
  ])("reads the skills %j names", (prompt, typedSkills) => {
    expect(
      reports.read("UserPromptSubmit", { prompt }).facts.typedSkills,
    ).toEqual(typedSkills);
  });

  it("reads none in the prompt of a subagent, which nobody typed", () => {
    const body = { prompt: "$tdd", agent_id: "agent-1" };

    expect(reports.read("UserPromptSubmit", body).facts.typedSkills).toEqual(
      [],
    );
  });
});
