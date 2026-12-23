import { ConversationScreenDomainService } from "@repo/core/modules/session/domain/services/conversation-screen/conversation-screen.domain-service";
import { describe, expect, it } from "vitest";

describe("ConversationScreenDomainService", () => {
  const screens = new ConversationScreenDomainService();

  it("shows the messages one under the other, the user's marked", () => {
    expect(
      screens.of([
        { from: "user", text: "Fix the login" },
        { from: "assistant", text: "Done.\nTests pass." },
      ]),
    ).toBe(
      "\u001B[1m❯ Fix the login\u001B[0m\r\n\r\n⏺ Done.\r\n  Tests pass.\u001B[0m",
    );
  });

  it("keeps the latest messages only", () => {
    const messages = Array.from({ length: 60 }, (_, index) => ({
      from: "assistant" as const,
      text: `reply ${String(index)}.`,
    }));

    const screen = screens.of(messages);

    expect(screen).not.toContain("reply 19.");
    expect(screen).toContain("reply 20.");
    expect(screen).toContain("reply 59.");
  });

  it("writes no control sequence of a message to the terminal", () => {
    expect(
      screens.of([
        { from: "assistant", text: "a\u001B[2Jb\u0007\u001B]52;c;eA==\u0007c" },
      ]),
    ).toBe("⏺ abc\u001B[0m");
  });

  it("shows nothing for a conversation with no message", () => {
    expect(screens.of([])).toBeNull();
  });
});
