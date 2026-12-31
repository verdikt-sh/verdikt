import { ofType } from "@nestjs/cqrs";
import { FakeHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/fake-hook-receiver.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { InMemoryTranscriptAdapter } from "@repo/core/modules/session/adapters/transcript/in-memory-transcript.adapter";
import { TRANSCRIPT_PORT } from "@repo/core/modules/session/adapters/transcript/transcript.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionReplyFailedEvent } from "@repo/core/modules/session/domain/session/session-reply-failed.event";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { UNHOOKED_REPORT_TIMINGS } from "@repo/core/modules/session/services/session-unhooked-report/session-unhooked-report.config";
import { SessionService } from "@repo/core/modules/session/session.service";
import { FAKE_CODEX } from "@repo/core/test-utils/codex-testing";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import {
  bootTaskCreation,
  FAKE_GIT,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const CLEARED = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5c";
const SUBAGENT = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5d";
const QUIET_MS = 40;

function fileOf(conversation: string): string {
  return `/home/fake/.codex/sessions/2026/12/28/rollout-2026-12-28T10-00-00-${conversation}.jsonl`;
}

function lineOf(type: string, payload: object): string {
  return `${JSON.stringify({ timestamp: "2026-12-28T10:00:01.000Z", type, payload })}\n`;
}

function endOf(turnId: string, error: object | null): string {
  return lineOf("event_msg", {
    type: "task_complete",
    turn_id: turnId,
    last_agent_message: error === null ? "Done." : null,
    ...(error === null ? {} : { error }),
  });
}

const REFUSED = { message: "the model refused", codex_error_info: "other" };

describe("SessionUnhookedReportService, in a session of Codex", () => {
  const receiver = new FakeHookReceiverAdapter();
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let transcript: InMemoryTranscriptAdapter;
  let token: string;
  let failed: SessionReplyFailedEvent[];
  let asked: SessionInputNeededEvent[];

  async function stored(): Promise<SessionAggregate> {
    const session = await bed.module
      .get<symbol, SessionRepositoryPort>(SESSION_REPOSITORY)
      .getById(SESSION);
    if (session === null) {
      throw new Error("the session is not stored");
    }
    return session;
  }

  function tell(event: string, body: object = {}): void {
    receiver.deliver({
      token,
      event,
      body: {
        session_id: CONVERSATION,
        transcript_path: fileOf(CONVERSATION),
        ...body,
      },
    });
  }

  async function expectStatus(status: string): Promise<void> {
    await vi.waitFor(async () => {
      expect((await stored()).status).toBe(status);
    });
  }

  async function expectStill(status: string): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    expect((await stored()).status).toBe(status);
  }

  beforeEach(async () => {
    const shell = new FakeShellEnvironmentAdapter();
    shell.launchEnv = {
      PATH: FAKE_GIT.slice(0, -"/git".length),
      HOME: "/home/fake",
    };
    shell.runnables.add(FAKE_CODEX);
    transcript = new InMemoryTranscriptAdapter();
    bed = await bootTaskCreation({
      overrides: [
        { provide: HOOK_RECEIVER_PORT, useValue: receiver },
        { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
        { provide: TRANSCRIPT_PORT, useValue: transcript },
        { provide: UNHOOKED_REPORT_TIMINGS, useValue: { everyMs: 5 } },
      ],
    });
    failed = [];
    asked = [];
    bed.events.pipe(ofType(SessionReplyFailedEvent)).subscribe((event) => {
      failed.push(event);
    });
    bed.events.pipe(ofType(SessionInputNeededEvent)).subscribe((event) => {
      asked.push(event);
    });
    sessions = bed.module.get(SessionService);
    await sessions.create({
      id: SESSION,
      taskId: TASK,
      agent: "codex",
      prompt: "Fix the login",
      model: "gpt-5.5",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
    await sessions.start({ sessionId: SESSION }, (start) => {
      token = start.env.VERDIKT_HOOK_TOKEN ?? "";
      return Promise.resolve(null);
    });
    tell("SessionStart");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("says a reply failed when only the conversation file tells it, and works again at the next prompt", async () => {
    transcript.append(fileOf(CONVERSATION), endOf("turn-0", REFUSED));
    tell("UserPromptSubmit", { turn_id: "turn-1" });
    await expectStatus("working");
    await expectStill("working");

    transcript.append(fileOf(CONVERSATION), endOf("turn-1", REFUSED));

    await expectStatus("failed");
    expect(failed).toEqual([
      new SessionReplyFailedEvent(TASK, SESSION, null, null),
    ]);

    tell("UserPromptSubmit", { turn_id: "turn-2" });
    await expectStatus("working");
    await expectStill("working");
  });

  it("leaves a reply that ends well to its hook", async () => {
    tell("UserPromptSubmit", { turn_id: "turn-1" });
    transcript.append(fileOf(CONVERSATION), endOf("turn-1", null));
    await expectStatus("working");
    await expectStill("working");

    tell("Stop", { last_assistant_message: "Done." });

    await expectStatus("unread");
    expect(failed).toEqual([]);
  });

  it("waits for the person while Codex asks a question, until it is answered or refused", async () => {
    const question = {
      tool_name: "request_user_input",
      tool_input: { questions: [{ id: "a", question: "Which color?" }] },
    };
    tell("UserPromptSubmit", { turn_id: "turn-1" });
    tell("PreToolUse", { ...question, tool_use_id: "call-1" });
    await expectStatus("needs-input");
    expect(asked).toEqual([
      new SessionInputNeededEvent(TASK, SESSION, "answer", "Which color?"),
    ]);

    tell("PostToolUse", { ...question, tool_use_id: "call-1" });
    await expectStatus("working");

    tell("PreToolUse", { ...question, tool_use_id: "call-2" });
    await expectStatus("needs-input");
    transcript.append(
      fileOf(CONVERSATION),
      lineOf("response_item", {
        type: "function_call_output",
        call_id: "call-2",
        output: "request_user_input is unavailable in Default mode",
      }),
    );
    await expectStatus("working");
  });

  it("keeps its reply ended when a subagent starts its own turn after it", async () => {
    tell("UserPromptSubmit", { turn_id: "turn-1" });
    tell("Stop", { last_assistant_message: "Done." });
    await expectStatus("unread");

    tell("UserPromptSubmit", {
      agent_id: SUBAGENT,
      turn_id: "turn-of-subagent",
      transcript_path: fileOf(SUBAGENT),
    });

    await expectStill("unread");
    await expect(stored()).resolves.toMatchObject({
      conversationFile: fileOf(CONVERSATION),
    });
  });

  it("does not go back to a conversation left with /clear when Codex says its end at the exit", async () => {
    tell("UserPromptSubmit", { turn_id: "turn-1" });
    tell("Stop", { last_assistant_message: "Done." });
    const cleared = {
      session_id: CLEARED,
      transcript_path: fileOf(CLEARED),
    };
    tell("SessionStart", { ...cleared, source: "clear" });
    tell("UserPromptSubmit", { ...cleared, turn_id: "turn-2" });
    await expectStatus("working");

    tell("SessionEnd");

    await expectStill("working");
    await expect(stored()).resolves.toMatchObject({
      conversationId: CLEARED,
      conversationFile: fileOf(CLEARED),
    });
  });
});
