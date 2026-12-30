import { existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { EventBus } from "@nestjs/cqrs";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowToolStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-tool-step-started.event";
import {
  FlowService,
  type ScriptStepEndInput,
} from "@repo/core/modules/flow/flow.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { StepPlaceService } from "@repo/core/modules/script/services/step-place/step-place.service";
import { StepScriptService } from "@repo/core/modules/script/services/step-script/step-script.service";
import { ToolStepService } from "@repo/core/modules/script/services/tool-step/tool-step.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import type { ToolCallRules } from "@repo/core/modules/tool/tool.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import {
  type AskedToolQuestion,
  bootRealTools,
  openToolQuestions,
  type RealToolBed,
  realToolsFolder,
  type ToolAnswer,
} from "@repo/core/test-utils/real-tool-testing";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  type MockInstance,
  vi,
} from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000ee";
const SEQ = 2;
const SLOW_MS = 30_000;
const WAIT = { timeout: 10_000, interval: 10 };
const VARIANT = {
  key: "PROJ-1",
  stepId: "build",
  folder: "build",
  label: "a",
  slug: "a",
};
const LONG_LOOP = "echo $$ > pid; while true; do sleep 0.1; done";

type Step = FlowToolStepStartedEvent["props"];

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("a tool step", { timeout: SLOW_MS }, () => {
  let top: string;
  let tree: string;
  let bed: RealToolBed;
  let isOpen: boolean;
  let rulesOf: MockInstance<FlowService["stepToolRulesOf"]>;
  let ended: Mock<(input: ScriptStepEndInput) => Promise<void>>;

  beforeEach(async () => {
    top = await realToolsFolder();
    tree = join(top, "tree");
    await mkdir(tree, { recursive: true });
    bed = await bootRealTools({ top, imports: [CoreScriptModule] });
    isOpen = true;
    ended = vi.fn((_input: ScriptStepEndInput) => Promise.resolve());
    const flows = bed.module.get(FlowService, { strict: false });
    vi.spyOn(flows, "scriptStepEnded").mockImplementation(ended);
    vi.spyOn(flows, "codeKept").mockResolvedValue();
    rulesOf = vi
      .spyOn(flows, "stepToolRulesOf")
      .mockResolvedValue({ flowTrusts: false, confirmAtStart: "none" });
    vi.spyOn(
      bed.module.get(StepPlaceService, { strict: false }),
      "placeAfterLaunch",
    ).mockResolvedValue({
      kind: "ready",
      place: { path: tree, repoId: bed.repoId },
    });
  });

  afterEach(async () => {
    await close();
    await rm(top, { recursive: true, force: true });
  });

  async function close(): Promise<void> {
    if (isOpen) {
      isOpen = false;
      await bed.module.close();
    }
  }

  function put(path: string, ...lines: string[]): Promise<string> {
    return bed.put(`tree/.verdikt/tools/${path}`, `${lines.join("\n")}\n`);
  }

  function publish(event: object): void {
    bed.module.get(EventBus, { strict: false }).publish(event);
  }

  function start(props: Partial<Step> = {}): void {
    publish(
      new FlowToolStepStartedEvent({
        runId: RUN,
        seq: SEQ,
        round: 1,
        attempt: 0,
        taskId: TASK,
        flow: "ship",
        stepId: "go",
        tool: { name: "go", level: "project", fingerprint: "at launch" },
        given: { kind: "named", values: {} },
        shown: { kind: "named", values: {} },
        declared: null,
        confirm: false,
        lane: false,
        variant: null,
        ...props,
      }),
    );
  }

  function questions(): Promise<AskedToolQuestion[]> {
    return openToolQuestions(bed.tools);
  }

  function asked(
    kind: AskedToolQuestion["ask"]["kind"],
  ): Promise<AskedToolQuestion> {
    return vi.waitFor(async () => {
      const question = (await questions()).find((one) => one.ask.kind === kind);
      if (question === undefined) {
        throw new Error(`no question about ${kind} is open`);
      }
      return question;
    }, WAIT);
  }

  async function reply(
    kind: AskedToolQuestion["ask"]["kind"],
    props: Partial<ToolAnswer> = {},
  ): Promise<void> {
    const { id } = await asked(kind);
    await bed.tools.answer({
      questionId: id,
      answer: "yes",
      keepWhileEditing: false,
      secret: null,
      ...props,
    });
  }

  async function ends(times = 1): Promise<ScriptStepEndInput> {
    await vi.waitFor(() => {
      expect(ended).toHaveBeenCalledTimes(times);
    }, WAIT);
    const [end] = ended.mock.lastCall ?? [];
    if (end === undefined) {
      throw new Error("the step has not ended");
    }
    return end;
  }

  async function pidOf(file = "pid"): Promise<number> {
    return vi.waitFor(async () => {
      const pid = Number(await readFile(join(tree, file), "utf8"));
      if (pid === 0) {
        throw new Error("the tool has not written its pid");
      }
      return pid;
    }, WAIT);
  }

  async function storedCalls(): Promise<string> {
    const { calls } = await bed.tools.taskCalls(TASK);
    return JSON.stringify(calls);
  }

  it("runs in the worktree of the task with its values, and gives back the outputs a later step may read", async () => {
    await put(
      "go.sh",
      "# Go.",
      "# inputs:",
      "#   who: { type: text }",
      "# outputs: [who, none, folder]",
      'printf \'{"who":"%s","none":null,"folder":"%s","more":1}\' "$2" "$PWD"',
    );
    start({
      given: { kind: "named", values: { who: "Ada" } },
      declared: ["who", "none", "folder"],
    });
    await reply("trust");

    expect(await ends()).toEqual({
      runId: RUN,
      seq: SEQ,
      attempt: 0,
      status: "success",
      outputs: { who: "Ada", folder: tree },
      failure: null,
      stopped: false,
    });
    const { calls } = await bed.tools.taskCalls(TASK);
    expect(calls).toMatchObject([
      {
        status: "passed",
        caller: { kind: "flow", runId: RUN, stepSeq: SEQ, attempt: 0 },
      },
    ]);
  });

  it("runs a personal tool there too", async () => {
    await bed.put("home/.verdikt/tools/mine.sh", "pwd > seen\n");
    start({ tool: { name: "mine", level: "personal", fingerprint: "f" } });
    await reply("trust");

    expect(await ends()).toMatchObject({ status: "success" });
    expect((await readFile(join(tree, "seen"), "utf8")).trim()).toBe(tree);
  });

  it("fails on a value its tool does not take once the references are filled, without asking anything", async () => {
    await put(
      "go.sh",
      "# Go.",
      "# inputs:",
      "#   count: { type: number }",
      "touch started",
    );
    start({ given: { kind: "named", values: { count: "many" } } });

    const { status, failure } = await ends();

    expect(status).toBe("error");
    expect(failure).toContain("count");
    expect(await questions()).toEqual([]);
    expect(existsSync(join(tree, "started"))).toBe(false);
  });

  it("fails on the exit code of its tool, which next: may route on", async () => {
    await put("go.sh", "exit 3");
    start();
    await reply("trust");

    expect(await ends()).toEqual({
      runId: RUN,
      seq: SEQ,
      attempt: 0,
      status: "failed",
      outputs: {},
      failure: null,
      stopped: false,
    });
  });

  it("stops its tool at the time limit, and says so", async () => {
    await put("go.sh", "# Go.", "# timeout: 1s", LONG_LOOP);
    start();
    await reply("trust");
    const pid = await pidOf();

    expect(await ends()).toMatchObject({
      status: "error",
      failure: "It was stopped after 1 second, its time limit.",
    });
    expect(isAlive(pid)).toBe(false);
  });

  it("fails when its tool is gone or was left out at the launch", async () => {
    start();
    expect(await ends()).toMatchObject({
      status: "error",
      failure: "go does not exist.",
    });

    await put("go.sh", "touch started");
    await bed.tools.leaveOut({ taskId: TASK, names: ["go"], broughtBack: [] });
    start({ attempt: 1 });

    expect(await ends(2)).toMatchObject({
      attempt: 1,
      status: "error",
      failure: "go was left out at launch.",
    });
  });

  async function callsFromSession(
    rules: Pick<ToolCallRules, "flowTrusts" | "confirmAtStart">,
    name = "go",
  ): Promise<void> {
    await bed.tools.run({
      repoId: bed.repoId,
      name,
      worktree: tree,
      given: { values: {}, arguments: [] },
      shown: null,
      trusts: false,
      caller: {
        kind: "agent",
        taskId: TASK,
        sessionId: "session-1",
        agent: "claude",
      },
      rules: { ...rules, stepConfirms: false },
    });
  }

  describe("in a flow that trusts its tools", () => {
    const TRUSTED = { flowTrusts: true, confirmAtStart: "none" } as const;

    beforeEach(() => {
      rulesOf.mockResolvedValue(TRUSTED);
    });

    it("runs a new tool and a changed one without asking, and both stay new out of the flow", async () => {
      await put("go.sh", "echo one");
      start();
      expect(await ends()).toMatchObject({ status: "success" });

      await put("go.sh", "echo two");
      start({ seq: SEQ + 1 });
      expect(await ends(2)).toMatchObject({ status: "success" });
      expect(await questions()).toEqual([]);
      expect(rulesOf).toHaveBeenCalledWith(RUN, "go");

      rulesOf.mockResolvedValue({ flowTrusts: false, confirmAtStart: "none" });
      start({ seq: SEQ + 2 });
      await reply("trust");
      expect(await ends(3)).toMatchObject({ status: "success" });
    });

    it("still asks for the confirm: of the step", async () => {
      await put("go.sh", "touch started");
      start({ confirm: true });
      await asked("confirm");
      expect(existsSync(join(tree, "started"))).toBe(false);
      await reply("confirm");

      expect(await ends()).toMatchObject({ status: "success" });
    });

    it("still asks for a key that is missing", async () => {
      await put("go.sh", "# Go.", "# secrets: [CRM_KEY]", "touch started");
      start();

      await reply("secret", { answer: "no" });

      expect(await ends()).toMatchObject({ failure: "CRM_KEY is missing." });
      expect(existsSync(join(tree, "started"))).toBe(false);
    });

    it("still asks about a personal tool, which is never on main", async () => {
      await bed.put("home/.verdikt/tools/mine.sh", "touch started\n");
      start({
        tool: { name: "mine", level: "personal", fingerprint: "f" },
      });
      await reply("trust", { answer: "no" });
      expect(await ends()).toMatchObject({ status: "error" });

      await callsFromSession(TRUSTED, "mine");
      await asked("trust");
      expect(existsSync(join(tree, "started"))).toBe(false);
    });

    it("asks a session again to confirm a tool that lost its confirm: during the run", async () => {
      await put("go.sh", "touch started");

      await callsFromSession({ flowTrusts: true, confirmAtStart: "always" });

      await asked("confirm");
      expect(existsSync(join(tree, "started"))).toBe(false);
    });

    it("asks a session about a new tool as soon as the flow does not trust it", async () => {
      await put("go.sh", "touch started");

      await callsFromSession({ flowTrusts: false, confirmAtStart: "none" });

      await asked("trust");
      expect(existsSync(join(tree, "started"))).toBe(false);
    });
  });

  describe("asks", () => {
    it("about a tool not trusted yet, and fails on a no", async () => {
      await put("go.sh", "touch started");
      start();
      await reply("trust", { answer: "no" });

      expect(await ends()).toMatchObject({
        status: "error",
        failure: "You chose not to run it.",
      });
      expect(existsSync(join(tree, "started"))).toBe(false);
    });

    it("again about a tool that changed since it was trusted, instead of failing", async () => {
      await put("go.sh", "echo one");
      start();
      await reply("trust");
      await ends();
      await put("go.sh", "echo two");
      start({ seq: SEQ + 1 });
      await reply("trust");

      expect(await ends(2)).toMatchObject({ status: "success" });
    });

    it("again when its tool changes between the last check and the start", async () => {
      await put("go.sh", "touch old");
      start();
      await reply("trust");
      await ends();
      await rm(join(tree, "old"));
      bed.shell.beforeSearch = async () => {
        await put("go.sh", "touch new");
      };

      start({ seq: SEQ + 1 });
      await asked("trust");
      expect(existsSync(join(tree, "new"))).toBe(false);
      await reply("trust");

      expect(await ends(2)).toMatchObject({ status: "success" });
      expect(existsSync(join(tree, "old"))).toBe(false);
      expect(existsSync(join(tree, "new"))).toBe(true);
    });

    it("for its own confirm: true each time, never for the confirm: of its tool", async () => {
      await put("go.sh", "# Go.", "# confirm: true", "touch started");
      start();
      await reply("trust");
      expect(await ends()).toMatchObject({ status: "success" });

      start({ seq: SEQ + 1, confirm: true });
      expect((await asked("confirm")).ask).toMatchObject({ by: "step" });
      expect(ended).toHaveBeenCalledTimes(1);
      await reply("confirm");

      expect(await ends(2)).toMatchObject({ status: "success" });
    });

    it("for a missing secret, then goes on with it in the same attempt", async () => {
      await put(
        "go.sh",
        "# Go.",
        "# secrets: [CRM_KEY]",
        "# outputs: [length]",
        'printf \'{"length":%s}\' "${#CRM_KEY}"',
      );
      start({ declared: ["length"] });
      await reply("trust");
      await reply("secret", { secret: "typed-key-1234567" });

      expect(await ends()).toMatchObject({
        attempt: 0,
        status: "success",
        outputs: { length: "17" },
      });
    });
  });

  it("masks the secrets of its outputs", async () => {
    const secret = "typed-key-1234567";
    await bed.module.get(FlowSecretService, { strict: false }).set({
      space: null,
      name: "CRM_KEY",
      value: secret,
      flows: null,
      tools: [],
    });
    await put(
      "go.sh",
      "# Go.",
      "# secrets: [CRM_KEY]",
      "# outputs: [key]",
      'printf \'{"key":"%s"}\' "$CRM_KEY"',
    );
    start({ declared: ["key"] });
    await reply("trust");

    const { status, outputs } = await ends();

    expect(status).toBe("success");
    expect(outputs.key).toBeDefined();
    expect(outputs.key).not.toContain(secret);
  });

  it("keeps every output of a tool that declares none, masked, and leaves out one too long", async () => {
    const secret = "typed-key-1234567";
    await bed.module.get(FlowSecretService, { strict: false }).set({
      space: null,
      name: "CRM_KEY",
      value: secret,
      flows: null,
      tools: [],
    });
    await put(
      "go.sh",
      "# Go.",
      "# secrets: [CRM_KEY]",
      "long=$(head -c 70000 /dev/zero | tr '\\0' a)",
      'printf \'{"id":"c1","key":"%s","none":null,"long":"%s"}\' "$CRM_KEY" "$long"',
    );
    start({ declared: null });
    await reply("trust");

    const { status, outputs } = await ends();

    expect(status).toBe("success");
    expect(Object.keys(outputs)).toEqual(["id", "key"]);
    expect(outputs.id).toBe("c1");
    expect(outputs.key).not.toContain(secret);
  });

  describe("with a secret input too short to be found in a text", () => {
    const SECRET = "s3c";
    const HIDDEN = "••••";

    it("runs with it, and shows it neither in the question nor in the call it keeps", async () => {
      await put(
        "go.sh",
        "# Go.",
        "# inputs:",
        "#   pin: { type: text }",
        "#   who: { type: text }",
        "touch ran-$2",
      );
      start({
        given: { kind: "named", values: { pin: SECRET, who: "Ada" } },
        shown: { kind: "named", values: { pin: HIDDEN, who: "Ada" } },
        confirm: true,
      });
      await reply("trust");
      const { ask, callId } = await asked("confirm");
      expect(ask).toMatchObject({
        given: { values: { pin: [HIDDEN], who: ["Ada"] } },
      });
      await reply("confirm");

      expect(await ends()).toMatchObject({ status: "success" });
      expect(existsSync(join(tree, `ran-${SECRET}`))).toBe(true);
      expect(await storedCalls()).not.toContain(SECRET);
      const { calls } = await bed.tools.taskCalls(TASK);
      expect(calls).toMatchObject([
        {
          id: callId,
          given: {
            values: { pin: [HIDDEN], who: ["Ada"] },
            masked: { values: ["pin"], arguments: false },
          },
        },
      ]);
    });

    it("does not say it when the tool refuses it", async () => {
      await put(
        "go.sh",
        "# Go.",
        "# inputs:",
        "#   pin: { type: number }",
        "true",
      );
      start({
        given: { kind: "named", values: { pin: SECRET } },
        shown: { kind: "named", values: { pin: HIDDEN } },
      });

      const { failure } = await ends();

      expect(failure).toBe(`--pin is a number, not ${HIDDEN}.`);
      expect(await storedCalls()).not.toContain(SECRET);
    });

    it("hides it in a list of arguments too", async () => {
      await put("go.sh", "touch ran-$1");
      start({
        given: { kind: "arguments", values: [SECRET, "Ada"] },
        shown: { kind: "arguments", values: [HIDDEN, "Ada"] },
      });
      await reply("trust");

      expect(await ends()).toMatchObject({ status: "success" });
      expect(existsSync(join(tree, `ran-${SECRET}`))).toBe(true);
      expect(await storedCalls()).not.toContain(SECRET);
    });
  });

  it("gives a tool played as a variant the folder of its artifacts, and none to another", async () => {
    await put("go.sh", 'printf "%s" "$VERDIKT_ARTIFACTS_DIR" > "$1"');
    start({ given: { kind: "arguments", values: ["alone"] } });
    await reply("trust");
    await ends();
    start({
      attempt: 1,
      given: { kind: "arguments", values: ["variant"] },
      variant: VARIANT,
    });
    await ends(2);

    await expect(readFile(join(tree, "alone"), "utf8")).resolves.toBe("");
    await expect(readFile(join(tree, "variant"), "utf8")).resolves.toBe(
      bed.module.get(VariantService, { strict: false }).artifactsFolderOf({
        worktree: tree,
        taskId: TASK,
        place: VARIANT,
      }),
    );
  });

  it("really stops its tool when its task turns off", async () => {
    await put("go.sh", LONG_LOOP);
    start();
    await reply("trust");
    const pid = await pidOf();

    publish(new TaskStateChangedEvent(TASK, "off"));

    expect(await ends()).toMatchObject({ stopped: true, outputs: {} });
    expect(isAlive(pid)).toBe(false);
  });

  it("has no process left once its run is stopped, and runs none whose question was open", async () => {
    const steps = bed.module.get(ToolStepService, { strict: false });
    await put("go.sh", LONG_LOOP);
    start();
    await reply("trust");
    const pid = await pidOf();
    await put("other.sh", "touch started");
    start({
      seq: SEQ + 1,
      tool: { name: "other", level: "project", fingerprint: "f" },
    });
    await asked("trust");

    await steps.stopRun(RUN);

    expect(isAlive(pid)).toBe(false);
    expect(await ends(2)).toMatchObject({ stopped: true });
    expect(await questions()).toEqual([]);
    expect(existsSync(join(tree, "started"))).toBe(false);
  });

  it("lets a run be put away once everything it ran is gone, whether it has a tool step or not", async () => {
    const flows = bed.module.get(FlowService, { strict: false });
    const given = vi.spyOn(flows, "stopsScriptsWith");
    await bed.module.get(StepScriptService, { strict: false }).onModuleInit();
    const [stop] = given.mock.lastCall ?? [];
    const run = { runId: RUN, taskId: TASK, laneSeqs: [] };

    await expect(stop?.(run)).resolves.toBe(true);

    await put("go.sh", LONG_LOOP);
    start();
    await reply("trust");
    await pidOf();
    await expect(stop?.(run)).resolves.toBe(true);

    await put("stuck.sh", "echo $$ > stuck; while true; do sleep 0.1; done");
    start({
      seq: SEQ + 1,
      tool: { name: "stuck", level: "project", fingerprint: "f" },
    });
    await reply("trust");
    await pidOf("stuck");
    const processes = bed.module.get(ProcessService, { strict: false });
    const reap = processes.reapOwner.bind(processes);
    vi.spyOn(processes, "reapOwner").mockImplementation(async (owner) => [
      ...(await reap(owner)),
      "unconfirmed",
    ]);
    await expect(stop?.(run)).resolves.toBe(false);
  });

  it("ends as cut by its budget, with no failure of its own", async () => {
    await put("go.sh", LONG_LOOP);
    start();
    await reply("trust");
    const pid = await pidOf();

    publish(
      new FlowBudgetReachedEvent({
        runId: RUN,
        taskId: TASK,
        seq: SEQ,
        flow: "ship",
        label: "a",
        kind: "tool",
      }),
    );

    expect(await ends()).toEqual({
      runId: RUN,
      seq: SEQ,
      attempt: 0,
      status: "error",
      outputs: {},
      failure: null,
      stopped: false,
    });
    expect(isAlive(pid)).toBe(false);
  });

  it("stops the attempt before when a new one starts", async () => {
    await put("go.sh", "echo $$ > pid-$1; while true; do sleep 0.1; done");
    start({ given: { kind: "arguments", values: ["one"] } });
    await reply("trust");
    const first = await pidOf("pid-one");

    start({ attempt: 1, given: { kind: "arguments", values: ["two"] } });

    const second = await pidOf("pid-two");
    expect(await ends()).toMatchObject({ attempt: 0, stopped: true });
    expect(isAlive(first)).toBe(false);
    expect(isAlive(second)).toBe(true);
  });

  it("says a step began when its tool may have run, not when Verdikt quit before it answered", async () => {
    const began = (attempt: number) =>
      bed.tools.stepBegan({ runId: RUN, seq: SEQ, attempt });
    await expect(began(0)).resolves.toBe(false);
    await put("go.sh", "true");
    start();
    await reply("trust");
    await ends();
    start({ attempt: 1, confirm: true });
    await asked("confirm");
    await expect(began(1)).resolves.toBe(true);

    await close();
    bed = await bootRealTools({ top, imports: [CoreScriptModule] });
    isOpen = true;

    await expect(began(0)).resolves.toBe(true);
    await expect(began(1)).resolves.toBe(false);
    await expect(began(2)).resolves.toBe(false);
  });

  it("tells nothing when Verdikt quits, whether its tool runs or waits for an answer", async () => {
    await put("go.sh", LONG_LOOP);
    start();
    await reply("trust");
    const pid = await pidOf();
    await put("other.sh", "touch started");
    start({
      seq: SEQ + 1,
      tool: { name: "other", level: "project", fingerprint: "f" },
    });
    await asked("trust");

    await close();

    expect(ended).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(isAlive(pid)).toBe(false);
    }, WAIT);
  });
});
