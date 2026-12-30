import { setImmediate } from "node:timers/promises";

import { EventBus } from "@nestjs/cqrs";
import { CoreCommandQuestionModule } from "@repo/core/modules/command-question/command-question.module";
import {
  type AskCommandQuestionInput,
  type AskedCommandQuestion,
  type CommandQuestionSettlement,
  CommandQuestionService,
  OPEN_QUESTIONS_AT_MOST,
} from "@repo/core/modules/command-question/command-question.service";
import { StepQuestionAskedEvent } from "@repo/core/modules/command-question/domain/command-question/step-question-asked.event";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const YES = { allowed: true, hidden: null, settled: false, published: null };
const NO = { allowed: false, hidden: null, settled: false, published: null };

describe("CommandQuestionService", () => {
  let bed: TaskCreationBed;
  let questions: CommandQuestionService;
  let run: AskCommandQuestionInput["run"];
  let ran: (string | null)[];

  beforeEach(async () => {
    bed = await bootTaskCreation({ imports: [CoreCommandQuestionModule] });
    questions = bed.module.get(CommandQuestionService);
    ran = [];
    run = (hidden) => {
      ran.push(hidden);
      return Promise.resolve({
        outcome: "done",
        message: "Deleted",
        data: { deleted: 1 },
      });
    };
    await bed.module.get(SessionService).create({
      id: SESSION,
      taskId: TASK,
      prompt: "Write the tests",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function asked(key = "delete notes"): Promise<AskedCommandQuestion> {
    const question = await questions.ask({
      owner: { kind: "session", taskId: TASK, sessionId: SESSION },
      asker: "Claude",
      action: "delete the document",
      subjects: ['"notes.md"'],
      details: [],
      cannotUndo: true,
      lasting: null,
      review: null,
      calls: [],
      hidden: null,
      key,
      run,
    });
    if (question === null) {
      throw new Error("the question was refused");
    }
    return question;
  }

  async function status(): Promise<string | undefined> {
    const found = await bed.module.get(SessionService).forTasks([TASK]);
    return found.get(TASK)?.[0]?.status;
  }

  it("does nothing until the user answers, then does it once", async () => {
    const { id, settlement } = await asked();
    expect(ran).toEqual([]);
    expect(questions.open()).toHaveLength(1);

    const [first, second] = await Promise.all([
      questions.answer(id, YES),
      questions.answer(id, NO),
    ]);

    expect(first).toEqual({
      outcome: "done",
      message: "Deleted",
      data: { deleted: 1 },
    });
    expect(second).toEqual(first);
    await expect(settlement).resolves.toEqual(first);
    expect(ran).toEqual([null]);
    expect(questions.open()).toEqual([]);
  });

  it("does nothing on a no, nor when a screen of the app already did it", async () => {
    const denied = await asked();
    await expect(questions.answer(denied.id, NO)).resolves.toEqual({
      outcome: "denied",
      message: null,
      data: null,
    });
    const settled = await asked();
    await expect(
      questions.answer(settled.id, { ...YES, settled: true, published: null }),
    ).resolves.toEqual({
      outcome: "done",
      message: null,
      data: null,
    });
    expect(ran).toEqual([]);
  });

  it("joins the same question while it is open, and refuses one too many", async () => {
    const first = await asked();
    const again = await asked();
    expect(again.id).toBe(first.id);

    for (let at = 1; at < OPEN_QUESTIONS_AT_MOST; at += 1) {
      await asked(`other ${String(at)}`);
    }
    await expect(asked("one too many")).rejects.toThrow("refused");
  });

  it("shows the session as needing input while a question is open, whatever its status", async () => {
    const needs = vi.fn<(event: SessionInputNeededEvent) => void>();
    bed.module.get(EventBus).subscribe((event) => {
      if (event instanceof SessionInputNeededEvent) needs(event);
    });
    await expect(status()).resolves.toBe("idle");

    const { id } = await asked();
    await expect(status()).resolves.toBe("needs-input");
    expect(needs).toHaveBeenCalledTimes(1);
    expect(needs.mock.calls[0]?.[0].request).toBe(
      'Claude wants to delete the document "notes.md"',
    );

    await questions.answer(id, NO);
    await expect(status()).resolves.toBe("idle");
  });

  it("withdraws the questions of a session that ends, with nothing done", async () => {
    const { id, settlement } = await asked();
    bed.module
      .get(EventBus)
      .publish(new SessionEndedEvent(TASK, SESSION, null));

    await expect(settlement).resolves.toEqual({
      outcome: "gone",
      message: null,
      data: null,
    });
    await setImmediate();
    await expect(questions.answer(id, YES)).resolves.toMatchObject({
      outcome: "gone",
    });
    expect(ran).toEqual([]);
  });

  it("tells that a script step asks, and closes the question once answered", async () => {
    const told: unknown[] = [];
    bed.module.get(EventBus).subscribe((event) => {
      told.push(event);
    });
    const step = { taskId: TASK, runId: "run-1", seq: 2 };
    const question = await questions.ask({
      owner: { ...step, kind: "step" },
      asker: "The script",
      action: "delete the document",
      subjects: ['"notes.md"'],
      details: [],
      cannotUndo: true,
      lasting: null,
      review: null,
      calls: [],
      hidden: null,
      key: "delete notes",
      run,
    });

    expect(told).toEqual([
      new StepQuestionAskedEvent({
        ...step,
        questionId: question?.id ?? "",
        request: 'The script wants to delete the document "notes.md"',
      }),
    ]);
    const found = questions.find(question?.id ?? "");
    expect(found?.isOpen).toBe(true);
    await questions.answer(question?.id ?? "", NO);
    await expect(found?.closed).resolves.toBeUndefined();
    expect(questions.find(question?.id ?? "")?.isOpen).toBe(false);
  });

  it("says that an allowed command failed", async () => {
    run = () => Promise.reject(new Error("disk full"));
    const { id } = await asked();
    await expect(
      questions.answer(id, YES),
    ).resolves.toEqual<CommandQuestionSettlement>({
      outcome: "failed",
      message: null,
      data: null,
    });
  });

  it("tells each change to who watches", async () => {
    const stop = new AbortController();
    const seen: number[] = [];
    const watching = (async () => {
      for await (const open of questions.watchOpen({ signal: stop.signal })) {
        seen.push(open.questions.length);
      }
    })();
    await setImmediate();
    const { id } = await asked();
    await setImmediate();
    await questions.answer(id, NO);
    await setImmediate();
    stop.abort();
    await watching;
    expect(seen).toEqual([0, 1, 0]);
  });

  it("shows a question asked between the first answer and the next read", async () => {
    const stop = new AbortController();
    const open = questions.watchOpen({ signal: stop.signal });
    await open.next();
    await asked();

    const next = await open.next();

    expect(next.value).toMatchObject({ questions: [{ asker: "Claude" }] });
    stop.abort();
    await open.next();
  });
});
