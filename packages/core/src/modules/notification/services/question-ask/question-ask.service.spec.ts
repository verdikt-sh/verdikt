import { rm } from "node:fs/promises";

import {
  type AskCommandQuestionInput,
  CommandQuestionService,
} from "@repo/core/modules/command-question/command-question.service";
import { CANNOT_UNDO } from "@repo/core/modules/notification/domain/services/question-text/question-text.domain-service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  bootNotifierTools,
  type NotifierToolBed,
} from "@repo/core/test-utils/notifier-tool-testing";
import {
  openToolQuestions,
  realToolsFolder,
} from "@repo/core/test-utils/real-tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OWNER = { kind: "session", taskId: TASK, sessionId: SESSION } as const;
const WAIT = { interval: 10 };
const SLOW_MS = 30_000;

describe("the questions a tool can answer", { timeout: SLOW_MS }, () => {
  let top: string;
  let bed: NotifierToolBed;
  let questions: CommandQuestionService;
  let run: AskCommandQuestionInput["run"];

  beforeEach(async () => {
    top = await realToolsFolder();
    bed = await bootNotifierTools(top);
    bed.presence.set(null);
    await bed.putPhone();
    await bed.add();
    questions = bed.module.get(CommandQuestionService);
    run = vi.fn<AskCommandQuestionInput["run"]>(() =>
      Promise.resolve({ outcome: "done", message: null, data: null }),
    );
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
    await rm(top, { recursive: true, force: true });
  });

  function ask(change: Partial<AskCommandQuestionInput> = {}) {
    return questions.ask({
      owner: OWNER,
      asker: "Claude",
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
      ...change,
    });
  }

  async function start(): Promise<void> {
    await bed.put(
      "home/.verdikt/tools/go.sh",
      '# Go.\n# confirm: true\necho ran >> "$HOME/ran.txt"\necho "{}"\n',
    );
    await bed.tools.run({
      repoId: null,
      name: "go",
      worktree: null,
      given: { values: {}, arguments: [] },
      shown: null,
      caller: {
        kind: "agent",
        taskId: TASK,
        sessionId: SESSION,
        agent: "Claude",
      },
      rules: {
        flowTrusts: false,
        stepConfirms: null,
        confirmAtStart: "none",
      },
      trusts: false,
    });
  }

  it("runs the command of an agent once it is approved from the tool", async () => {
    await ask();
    const [words = []] = await bed.waitsFor(1);
    expect(words).toEqual(
      expect.arrayContaining([
        "tool-ask",
        `Claude wants to delete the document "notes.md"`,
        CANNOT_UNDO,
        "approve",
        "reject",
      ]),
    );

    await bed.brings({ choice: "approve" });

    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledOnce();
    }, WAIT);
    expect(questions.open()).toEqual([]);
  });

  it("does nothing once it is rejected from the tool", async () => {
    await ask();
    await bed.brings({ choice: "reject" });

    await vi.waitFor(() => {
      expect(questions.open()).toEqual([]);
    }, WAIT);
    expect(run).not.toHaveBeenCalled();
  });

  it("stops waiting there once it is answered in Verdikt", async () => {
    const asked = await ask();
    await bed.waitsFor(1);

    await questions.answer(asked?.id ?? "", {
      allowed: false,
      hidden: null,
      settled: false,
      published: null,
    });

    expect(await bed.ends("stopped")).toMatchObject({ choice: null });
  });

  it("tells what the command does in full, and answers the question it was sent for", async () => {
    await ask({ key: "first", details: ["It also deletes its comments"] });
    await bed.waitsFor(1);
    const second = await ask({ key: "second", details: ["Only the draft"] });
    const calls = await bed.waitsFor(2);
    expect(calls[0]).toContain("It also deletes its comments");
    expect(calls[1]).toContain("Only the draft");

    await questions.answer(second?.id ?? "", {
      allowed: false,
      hidden: null,
      settled: false,
      published: null,
    });
    expect((await bed.sent()).map(({ outcome }) => outcome)).toContain(
      "waiting",
    );
    await bed.brings({ choice: "approve" });

    await vi.waitFor(() => {
      expect(run).toHaveBeenCalledOnce();
    }, WAIT);
  });

  it("only tells a question that needs a value typed in Verdikt", async () => {
    await ask({ hidden: { label: "The new key", atLeast: 1 } });

    const [words = []] = await bed.waitsFor(1);
    expect(words).not.toContain("--choices");
    await bed.ends("sent");
    expect(questions.open()).toHaveLength(1);
  });

  describe("asked before a tool runs", () => {
    it("never lets a tool trust another one", async () => {
      await start();

      const [words = []] = await bed.waitsFor(1);
      expect(words).toContain("tool-ask");
      expect(words).not.toContain("--choices");
      expect((await openToolQuestions(bed.tools))[0]?.ask.kind).toBe("trust");
    });

    it("runs it once it is approved from the tool", async () => {
      await start();
      await bed.waitsFor(1);
      const [question] = await openToolQuestions(bed.tools);
      await bed.tools.answer({
        questionId: question?.id ?? "",
        answer: "yes",
        keepWhileEditing: false,
        secret: null,
      });
      const calls = await bed.waitsFor(2);
      expect(calls[1]).toEqual(expect.arrayContaining(["approve", "reject"]));

      await bed.brings({ choice: "approve" });

      await vi.waitFor(async () => {
        const { calls: ran } = await bed.tools.taskCalls(TASK);
        expect(ran[0]?.status).toBe("passed");
      }, WAIT);
    });
  });
});
