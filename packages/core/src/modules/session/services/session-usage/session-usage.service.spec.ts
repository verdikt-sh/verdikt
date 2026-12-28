import type { EventBus } from "@nestjs/cqrs";
import type { AgentEvent } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { InMemoryTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/in-memory-transcript.adapter";
import { SessionTokensReachedEvent } from "@repo/core/modules/session/domain/session/session-tokens-reached.event";
import { SessionUsageService } from "@repo/core/modules/session/services/session-usage/session-usage.service";
import { CLAUDE_CONVERSATION } from "@repo/core/test-utils/agent-testing";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it } from "vitest";

const SESSION = "0190a3c2-7b1e-7c00-9000-0000000000b1";
const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const FILE = "/home/ada/.claude/projects/app/conversation.jsonl";

function assistant(
  id: string,
  { input, output }: { input: number; output: number },
): string {
  return `${JSON.stringify({
    type: "assistant",
    message: {
      id,
      role: "assistant",
      usage: {
        input_tokens: input,
        output_tokens: output,
        cache_read_input_tokens: 90_000,
      },
    },
  })}\n`;
}

const PROMPT = `${JSON.stringify({ type: "user", message: { role: "user", content: "Go." } })}\n`;

describe("SessionUsageService", () => {
  let transcript: InMemoryTranscriptAdapter;
  let published: unknown[];
  let usage: SessionUsageService;

  beforeEach(() => {
    transcript = new InMemoryTranscriptAdapter();
    published = [];
    const events: Pick<EventBus, "publish"> = {
      publish: (event: unknown) => {
        published.push(event);
      },
    };
    usage = new SessionUsageService(
      transcript,
      events as EventBus,
      new LoggingService(new FakeLoggerAdapter()),
    );
  });

  function heard(
    event: AgentEvent = "tool-ended",
    goesOn = false,
  ): Promise<void> {
    return usage.heard(SESSION, {
      event,
      file: FILE,
      taskId: TASK,
      conversation: CLAUDE_CONVERSATION,
      goesOn,
    });
  }

  it("leaves out what a conversation spent before the session went on from it", async () => {
    usage.limit(SESSION, 1000);
    transcript.append(FILE, assistant("msg_1", { input: 900, output: 900 }));
    await heard("session-started", true);
    transcript.append(FILE, assistant("msg_1", { input: 900, output: 900 }));
    transcript.append(FILE, assistant("msg_2", { input: 300, output: 300 }));
    await heard("tool-ended", true);
    expect(published).toEqual([]);

    transcript.append(FILE, assistant("msg_3", { input: 300, output: 300 }));
    await heard("tool-ended", true);
    expect(published).toHaveLength(1);
  });

  it("says once that a session reached its token limit, counting the input and output of each message once", async () => {
    usage.limit(SESSION, 1000);
    transcript.append(
      FILE,
      PROMPT + assistant("msg_1", { input: 300, output: 200 }),
    );
    transcript.append(FILE, assistant("msg_1", { input: 300, output: 200 }));
    await heard();
    expect(published).toEqual([]);

    transcript.append(FILE, assistant("msg_2", { input: 250, output: 250 }));
    await heard("reply-ended");
    transcript.append(FILE, assistant("msg_3", { input: 500, output: 500 }));
    await heard();

    expect(published).toEqual([
      new SessionTokensReachedEvent({ sessionId: SESSION, taskId: TASK }),
    ]);
  });

  it("reads only what the transcript gained since it last read, and a line once it is whole", async () => {
    usage.limit(SESSION, 1000);
    const line = assistant("msg_1", { input: 600, output: 300 });
    transcript.append(FILE, line.slice(0, 20));
    await heard();
    transcript.append(FILE, line.slice(20));
    await heard();
    expect(published).toEqual([]);

    transcript.append(FILE, assistant("msg_2", { input: 50, output: 50 }));
    await heard();

    expect(published).toHaveLength(1);
  });

  it("reads the transcript only on a tool use or a reply's end", async () => {
    usage.limit(SESSION, 100);
    transcript.append(FILE, assistant("msg_1", { input: 100, output: 100 }));

    await heard("prompt-submitted");
    expect(published).toEqual([]);
    await heard("reply-ended");

    expect(published).toHaveLength(1);
  });

  it("counts nothing for a session with no limit, or one forgotten", async () => {
    transcript.append(FILE, assistant("msg_1", { input: 5000, output: 5000 }));
    await heard();
    usage.limit(SESSION, 100);
    usage.forget(SESSION);
    await heard();

    expect(published).toEqual([]);
  });
});
