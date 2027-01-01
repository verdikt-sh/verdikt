import { codexBed } from "@repo/core/test-utils/codex-testing";
import { describe, expect, it } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const FILE = `rollout-2026-12-25T10-00-00-${CONVERSATION}.jsonl`;

function line(role: string, texts: string[]): string {
  return typedLine("message", { role, texts });
}

function typedLine(
  type: string,
  { role, texts }: { role: string; texts: string[] },
): string {
  return JSON.stringify({
    type: "response_item",
    payload: {
      type,
      role,
      content: texts.map((text) => ({ type: "text", text })),
    },
  });
}

function eventLine(payload: object): string {
  return JSON.stringify({ type: "event_msg", payload });
}

function outputLine(output: string): string {
  return JSON.stringify({
    type: "response_item",
    payload: { type: "function_call_output", call_id: "call-1", output },
  });
}

describe("CodexConversationService", () => {
  const { conversation, shell } = codexBed();

  it("keeps its conversations under the sessions folder of the Codex home", () => {
    shell.launchEnv = { HOME: "/home/ada" };
    expect(conversation.folder()).toBe("/home/ada/.codex/sessions");

    shell.launchEnv = { HOME: "/home/ada", CODEX_HOME: "/work/codex" };
    expect(conversation.folder()).toBe("/work/codex/sessions");
  });

  it("keeps the whole of a conversation in its file", () => {
    expect(conversation.sidePlaces).toBeNull();
  });

  it.each([
    { inside: ["2026", "12", "25", FILE], named: true },
    { inside: ["2026", "12", FILE], named: false },
    { inside: ["2026", "12", "25", `${CONVERSATION}.jsonl`], named: false },
    { inside: ["2026", "12", "25", "rollout-x-other.jsonl"], named: false },
  ])("takes $inside for its file: $named", ({ inside, named }) => {
    expect(conversation.isNamed(inside, CONVERSATION)).toBe(named);
  });

  it("goes to another account under the same day", () => {
    expect(
      conversation.carriedTo("/work", `/own/sessions/2026/12/25/${FILE}`),
    ).toEqual({ file: `/work/2026/12/25/${FILE}`, folders: [] });
  });

  it("reads what the user asked and what Codex answered", () => {
    expect(conversation.saidIn(line("user", ["Fix the login"]))).toEqual({
      from: "user",
      text: "Fix the login",
    });
    expect(conversation.saidIn(line("assistant", ["One", "Two"]))).toEqual({
      from: "assistant",
      text: "One\n\nTwo",
    });
    expect(conversation.turnIn(line("assistant", ["One", "Two"]))).toEqual({
      from: "assistant",
      text: "Two",
    });
  });

  it.each([
    ["a line that is no JSON", "{"],
    ["the context Codex adds", line("user", ["<environment_context>x"])],
    ["the project instructions", line("user", ["# AGENTS.md instructions"])],
    ["a developer message", line("developer", ["Rules"])],
    [
      "a tool call",
      typedLine("function_call", { role: "assistant", texts: ["x"] }),
    ],
  ])("reads nothing in %s", (_name, text) => {
    expect(conversation.saidIn(text)).toBeNull();
    expect(conversation.turnIn(text)).toBeNull();
  });

  it("counts the tokens of an answer without what Codex read again", () => {
    expect(
      conversation.usageIn(
        JSON.stringify({
          timestamp: "2026-12-28T10:00:01.000Z",
          type: "token_usage_record",
          payload: {
            thread_id: CONVERSATION,
            response_id: "resp_1",
            usage: {
              input_tokens: 1000,
              cached_input_tokens: 700,
              cache_write_input_tokens: 100,
              output_tokens: 50,
              reasoning_output_tokens: 20,
              total_tokens: 1050,
            },
          },
        }),
      ),
    ).toEqual({ messageId: "resp_1", tokens: 250 });
    expect(conversation.usageIn(line("user", ["token_usage_record"]))).toBe(
      null,
    );
  });

  it("tells a reply that failed, not one that ended", () => {
    const end = {
      type: "task_complete",
      turn_id: "turn-1",
      last_agent_message: null,
    };

    expect(
      conversation.unhookedIn(
        eventLine({
          ...end,
          error: { message: "no", codex_error_info: "other" },
        }),
      ),
    ).toEqual({ event: "reply-failed", promptId: "turn-1", toolUseId: null });
    expect(conversation.unhookedIn(eventLine(end))).toBeNull();
    expect(conversation.unhookedIn(eventLine({ ...end, error: null }))).toBe(
      null,
    );
  });

  it("tells a question that nobody could answer", () => {
    expect(
      conversation.unhookedIn(
        outputLine(
          "request_user_input was cancelled before receiving a response",
        ),
      ),
    ).toEqual({ event: "tool-failed", promptId: null, toolUseId: "call-1" });
    expect(conversation.unhookedIn(outputLine("Which color?"))).toBeNull();
  });
});
