import type { AgentEvent } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import type {
  HookFacts,
  SessionStatus,
} from "@repo/core/modules/session/domain/session/session.types";
import { SessionStatusService } from "@repo/core/modules/session/services/session-status/session-status.service";
import { SessionToolQuestionService } from "@repo/core/modules/session/services/session-tool-question/session-tool-question.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";
import { NO_HOOK_FACTS } from "@repo/core/test-utils/agent-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-8000-000000000002";

type Asker = ToolQuestionOpenedEvent["props"]["caller"];

const CLAUDE: Asker = {
  kind: "agent",
  taskId: TASK,
  sessionId: SESSION,
  agent: "Claude",
};

describe("SessionToolQuestionService", () => {
  let bed: TaskCreationBed;
  let asked: SessionInputNeededEvent[];

  beforeEach(async () => {
    bed = await bootTaskCreation();
    asked = [];
    bed.events.subscribe((event) => {
      if (event instanceof SessionInputNeededEvent) {
        asked.push(event);
      }
    });
    await bed.module.get(SessionService).create({
      id: SESSION,
      taskId: TASK,
      prompt: "Fix the login",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function report(event: AgentEvent, facts: Partial<HookFacts> = {}) {
    const status = bed.module.get(SessionStatusService);
    return bed.module.get(SessionWriteService).run(SESSION, (queued) =>
      status.report(queued, {
        event,
        facts: { ...NO_HOOK_FACTS, ...facts },
        ask: null,
      }),
    );
  }

  function opened(questionId: string, caller: Asker = CLAUDE): Promise<void> {
    return bed.module.get(SessionToolQuestionService).handle(
      new ToolQuestionOpenedEvent({
        questionId,
        caller,
        request: "Trust the new tool go?",
      }),
    );
  }

  function closed(questionId: string): Promise<void> {
    return bed.module
      .get(SessionToolQuestionService)
      .handle(new ToolQuestionClosedEvent({ questionId, caller: CLAUDE }));
  }

  async function shown(): Promise<SessionStatus | undefined> {
    const sessions = await bed.module.get(SessionService).forTasks([TASK]);
    return sessions.get(TASK)?.[0]?.status;
  }

  async function streamed(): Promise<SessionStatus | undefined> {
    const stream = bed.module.get(SessionService).watchStatuses({});
    const next = await stream.next();
    await stream.return(undefined);
    if (next.done === true) {
      throw new Error("the stream gave no status");
    }
    return next.value.changes.find(({ sessionId }) => sessionId === SESSION)
      ?.status;
  }

  it("shows that the session needs input whatever its hooks report, then its real status", async () => {
    await report("prompt-submitted");
    await opened("one");
    expect(await shown()).toBe("needs-input");

    await report("tool-started", { toolUseId: "a", toolName: "Bash" });
    await report("tool-ended", { toolUseId: "a" });
    await report("prompt-submitted");
    expect([await shown(), await streamed()]).toEqual([
      "needs-input",
      "needs-input",
    ]);

    await report("reply-ended");
    expect(await streamed()).toBe("needs-input");

    await closed("one");
    expect([await shown(), await streamed()]).toEqual(["unread", "unread"]);
  });

  it("keeps the need for input until the last of its questions closes", async () => {
    await opened("one");
    await opened("two");
    await closed("one");
    expect(await streamed()).toBe("needs-input");

    await closed("two");
    expect(await streamed()).toBe("idle");
  });

  it("notifies as a permission request does, once per question", async () => {
    await opened("one");
    await closed("one");

    expect(asked).toEqual([
      new SessionInputNeededEvent(
        TASK,
        SESSION,
        "permission",
        "Trust the new tool go?",
        "one",
      ),
    ]);
  });

  it("says nothing of a question closed before the session could show it", async () => {
    const opening = opened("one");
    await closed("one");
    await opening;

    expect(asked).toEqual([]);
  });

  it("leaves the question of a step to the flow, and that of a session gone alone", async () => {
    await opened("one", {
      kind: "flow",
      taskId: TASK,
      runId: "run",
      stepSeq: 1,
      attempt: 0,
      flow: "report",
    });
    await opened("two", { ...CLAUDE, sessionId: "gone" });

    expect(asked).toEqual([]);
    expect(await shown()).toBe("idle");
  });
});
