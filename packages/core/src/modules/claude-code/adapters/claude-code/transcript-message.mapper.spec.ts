import { messageSaidIn } from "@repo/core/modules/claude-code/adapters/claude-code/transcript-message.mapper";
import { describe, expect, it } from "vitest";

function line(entry: Record<string, unknown>): string {
  return JSON.stringify(entry);
}

describe("messageSaidIn", () => {
  it("reads what the user typed and what the agent answered", () => {
    expect(
      messageSaidIn(
        line({ type: "user", message: { content: "Fix the login" } }),
      ),
    ).toEqual({ from: "user", text: "Fix the login" });
    expect(
      messageSaidIn(
        line({
          type: "assistant",
          message: {
            content: [
              { type: "thinking", thinking: "Hmm" },
              { type: "text", text: "Done." },
              { type: "tool_use", name: "Bash", input: {} },
            ],
          },
        }),
      ),
    ).toEqual({ from: "assistant", text: "Done." });
  });

  it.each([
    ["a line that is no JSON", "{"],
    ["a line of another type", line({ type: "ai-title", title: "Login" })],
    [
      "a tool result",
      line({
        type: "user",
        message: { content: [{ type: "tool_result", content: "ok" }] },
      }),
    ],
    [
      "a message of Claude Code's own",
      line({ type: "user", isMeta: true, message: { content: "Caveat" } }),
    ],
    [
      "a message of a subagent",
      line({ type: "user", isSidechain: true, message: { content: "Look" } }),
    ],
    [
      "a command Claude Code wrapped in tags",
      line({
        type: "user",
        message: { content: "<command-name>/clear</command-name>" },
      }),
    ],
  ])("reads nothing in %s", (_name, text) => {
    expect(messageSaidIn(text)).toBeNull();
  });
});
