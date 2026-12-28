import { CodexReportService } from "@repo/core/modules/codex/services/codex-report/codex-report.service";
import { describe, expect, it } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

const FILE = `/home/ada/.codex/sessions/2026/12/28/rollout-2026-12-28T10-00-00-${CONVERSATION}.jsonl`;

const reports = new CodexReportService();

describe("CodexReportService", () => {
  it("learns the conversation and its file from the start of a session", () => {
    expect(
      reports.read("SessionStart", {
        session_id: CONVERSATION,
        transcript_path: FILE,
      }),
    ).toMatchObject({
      facts: {
        conversationId: CONVERSATION,
        conversationFile: FILE,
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

  it("tells what a turn runs with", () => {
    expect(
      reports.read("UserPromptSubmit", {
        session_id: CONVERSATION,
        turn_id: "turn-1",
        model: "gpt-5.5",
      }).facts,
    ).toMatchObject({ promptId: "turn-1", switchedModel: "gpt-5.5" });
  });

  it("hears the question Codex asks the person, and no other tool", () => {
    const question = {
      tool_use_id: "call-1",
      tool_input: {
        questions: [{ question: "Which\ncolor?" }, { question: "Which size?" }],
      },
    };

    expect(
      reports.read("PreToolUse", {
        ...question,
        tool_name: "request_user_input",
      }),
    ).toMatchObject({
      event: "tool-started",
      facts: { asksUser: true, toolUseId: "call-1" },
      ask: { ask: "answer", request: "Which color? Which size?" },
    });
    expect(
      reports.read("PreToolUse", { ...question, tool_name: "shell" }),
    ).toMatchObject({ facts: { asksUser: false }, ask: null });
  });

  it.each(["UserPromptSubmit", "SessionStart", "Stop", "Interrupt"])(
    "does not take the %s of a subagent for the session's",
    (event) => {
      expect(
        reports.read(event, {
          session_id: CONVERSATION,
          agent_id: "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5d",
          transcript_path: FILE,
          turn_id: "turn-1",
          model: "gpt-5.5",
        }),
      ).toMatchObject({
        event: null,
        facts: { conversationFile: null, promptId: null, switchedModel: null },
      });
    },
  );

  it("does not take the file of another conversation for the session's", () => {
    expect(
      reports.read("Stop", {
        session_id: "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5d",
        transcript_path: FILE,
      }).facts.conversationFile,
    ).toBeNull();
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
