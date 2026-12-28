import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { InMemoryTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/in-memory-transcript.adapter";
import { SessionLastReplyService } from "@repo/core/modules/session/services/session-last-reply/session-last-reply.service";
import { CLAUDE_CONVERSATION } from "@repo/core/test-utils/agent-testing";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it } from "vitest";

const SESSION = "0190a3c2-7b1e-7c00-8000-000000000001";
const FILE = "/home/ada/.claude/projects/app/conversation.jsonl";

function said(type: "user" | "assistant", text: string): string {
  const content = type === "user" ? text : [{ type: "text", text }];
  return `${JSON.stringify({ type, message: { content } })}\n`;
}

describe("SessionLastReplyService", () => {
  let transcript: InMemoryTranscriptAdapter;
  let replies: SessionLastReplyService;

  beforeEach(() => {
    transcript = new InMemoryTranscriptAdapter();
    replies = new SessionLastReplyService(
      transcript,
      { everyMs: 1, withinMs: 60_000 },
      new LoggingService(new FakeLoggerAdapter()),
    );
  });

  async function isWritten(): Promise<boolean> {
    return Promise.race([
      replies.written(SESSION).then(() => true),
      new Promise<boolean>((resolve) => {
        setTimeout(resolve, 30, false);
      }),
    ]);
  }

  it("waits for a reply its conversation does not have yet", async () => {
    transcript.append(FILE, said("user", "Count"));
    replies.ended(SESSION, {
      file: FILE,
      text: "Three.",
      conversation: CLAUDE_CONVERSATION,
    });

    await expect(isWritten()).resolves.toBe(false);
    const written = replies.written(SESSION);
    transcript.append(FILE, said("assistant", "Three."));

    await expect(written).resolves.toBeUndefined();
  });

  it("does not take the same words of an earlier reply for the last one", async () => {
    transcript.append(FILE, said("user", "Count"));
    transcript.append(FILE, said("assistant", "Done."));
    transcript.append(FILE, said("user", "Again"));
    replies.ended(SESSION, {
      file: FILE,
      text: "Done.",
      conversation: CLAUDE_CONVERSATION,
    });

    await expect(isWritten()).resolves.toBe(false);
  });

  it("waits for nothing once the reply is there, with no reply, or in a conversation it cannot read", async () => {
    await expect(isWritten()).resolves.toBe(true);

    replies.ended(SESSION, {
      file: FILE,
      text: "Three.",
      conversation: CLAUDE_CONVERSATION,
    });
    transcript.append(FILE, '{"type":"event_msg"}\n');
    await expect(isWritten()).resolves.toBe(true);

    transcript.append(FILE, said("user", "Count"));
    transcript.append(FILE, said("assistant", "Three."));
    await expect(isWritten()).resolves.toBe(true);
  });

  it("waits for nothing when the user typed a command after the reply was written", async () => {
    transcript.append(FILE, said("user", "Count"));
    transcript.append(FILE, said("assistant", "Three."));
    replies.ended(SESSION, {
      file: FILE,
      text: "Three.",
      conversation: CLAUDE_CONVERSATION,
    });
    await expect(isWritten()).resolves.toBe(true);

    transcript.append(
      FILE,
      said("user", "<bash-input>git status</bash-input>"),
    );

    await expect(isWritten()).resolves.toBe(true);
  });

  it("waits for the same words said again by the next reply", async () => {
    transcript.append(FILE, said("user", "Count"));
    transcript.append(FILE, said("assistant", "Done."));
    replies.ended(SESSION, {
      file: FILE,
      text: "Done.",
      conversation: CLAUDE_CONVERSATION,
    });
    await expect(isWritten()).resolves.toBe(true);

    replies.forget(SESSION);
    replies.ended(SESSION, {
      file: FILE,
      text: "Done.",
      conversation: CLAUDE_CONVERSATION,
    });

    await expect(isWritten()).resolves.toBe(false);
  });

  it("waits no more once the session works again", async () => {
    transcript.append(FILE, said("user", "Count"));
    replies.ended(SESSION, {
      file: FILE,
      text: "Three.",
      conversation: CLAUDE_CONVERSATION,
    });
    const written = replies.written(SESSION);

    replies.forget(SESSION);

    await expect(written).resolves.toBeUndefined();
  });
});
