import { EventBus, ofType } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import { FlowAskOpenedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-opened.event";
import { FlowToolStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-tool-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootFlows,
  createFlowTask,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const TOOLS = `${FLOW_BED_ROOT}/.verdikt/tools`;
const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;

const FIND = `# Find a client.
# inputs:
#   client: { type: text, required: true }
# outputs: [id]
print(1)
`;

function flowText(...steps: string[]): string {
  return ["version: 2", "steps:", ...steps.map((line) => `  ${line}`), ""].join(
    "\n",
  );
}

const FIND_ADA = ["- tool: clients/find", "  with: { client: Ada }"];

function reading(output: string): string {
  return flowText(
    ...FIND_ADA,
    "- skill: implement",
    `  args: \${{ steps.find.outputs.${output} }}`,
  );
}

const NOTIFY = "#!/usr/bin/env bash\n";

const ENDED = {
  status: "success" as const,
  outputs: { id: "42" },
};

describe("a flow with a tool step", () => {
  let bed: FlowBed;
  let started: FlowToolStepStartedEvent["props"][];

  beforeEach(async () => {
    bed = await bootFlows();
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.toolDisk.put(`${TOOLS}/clients/find.py`, FIND);
    started = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowToolStepStartedEvent))
      .subscribe(({ props }) => started.push(props));
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function putFlows(texts: Readonly<Record<string, string>>): void {
    bed.flowDisk.put(
      FLOWS,
      Object.entries(texts).map(([name, text]) => ({ name, text })),
    );
  }

  async function problems(): Promise<Record<string, string | null>> {
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());
    return Object.fromEntries(
      groups
        .flatMap(({ flows }) => flows)
        .map(({ name, problem }) => [name, problem]),
    );
  }

  async function launch(
    text: string,
    others: Readonly<Record<string, string>> = {},
  ) {
    putFlows({ ship: text, ...others });
    const tools = bed.module.get(ToolService);
    const offered = await tools.projectAt({
      root: FLOW_BED_ROOT,
      commit: null,
    });
    await tools.trustShown({ root: FLOW_BED_ROOT, tools: offered }, offered);
    const flows = bed.module.get(FlowService);
    const asked = {
      repoId: bed.repoId,
      prompt: "/ship go",
      inputs: null,
      from: "base" as const,
      startRef: null,
      taskId: null,
      choices: firstSessionOf(TASK_ID),
    };
    const { flowTrusts } = await flows.prepare(asked);
    await flows.trust({ ...asked, questions: [], flowTrusts });
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/ship go",
      session: firstSessionOf(TASK_ID),
    });
    const view = await vi.waitFor(async () => {
      const found = await bed.queries.execute(
        new GetFlowRunQuery({ sessionId: SESSION_ID }),
      );
      if (found === null) throw new Error("the run has not started");
      return found;
    });
    await bed.module
      .get(FlowService)
      .next({ sessionId: SESSION_ID, fromStep: 0 });
    return view.runId;
  }

  async function storedRun(runId: string) {
    const run = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
    if (run === null) throw new Error("no such run");
    return run;
  }

  async function reachedAt(runId: string, seq: number) {
    await new Promise(setImmediate);
    return (await storedRun(runId)).stepAt(seq)?.budgetReachedAt ?? null;
  }

  describe("when the flow is read", () => {
    it("can start when its tool exists and gets what it needs, else says what is wrong with the step and its line", async () => {
      putFlows({
        good: flowText("- skill: implement", ...FIND_ADA),
        unknown: flowText("- skill: implement", "- tool: clients/ad"),
        empty: flowText("- tool: clients/find"),
        named: flowText("- skill: implement", "  tools: [clients, stats]"),
      });

      await expect(problems()).resolves.toEqual({
        good: null,
        unknown: "Line 4: step 2 runs clients/ad, which is not a tool.",
        empty:
          'Line 3: step 1 runs clients/find without its input "client", which is required.',
        named: expect.stringContaining(
          "names stats in its tools:, which is neither a tool nor a folder of tools.",
        ),
      });
    });

    it("lets a later step read the outputs its tool declares, and no other", async () => {
      putFlows({ declared: reading("id"), other: reading("name") });

      const { declared, other } = await problems();

      expect(declared).toBeNull();
      expect(other).toContain("name");
    });

    it("refuses a reference of with: to an input the flow does not have", async () => {
      putFlows({
        ship: flowText(
          "- tool: clients/find",
          "  with: { client: '${{ inputs.who }}' }",
        ),
      });

      await expect(problems()).resolves.toEqual({
        ship: expect.stringContaining("who"),
      });
    });

    it("takes a personal tool the project does not have", async () => {
      bed.toolDisk.put(`${FAKE_HOME}/.verdikt/tools/mine.py`, "print(1)\n");
      putFlows({ ship: flowText("- tool: mine") });

      await expect(problems()).resolves.toEqual({ ship: null });
    });

    it("checks the flow of the base ref against the tools of that commit, and a local flow against those of the folder", async () => {
      bed.git.addRepository({
        root: FLOW_BED_ROOT,
        originHead: "origin/main",
        current: "feat/ship",
      });
      bed.git.commitBase({
        root: FLOW_BED_ROOT,
        commit: COMMIT,
        tree: {
          ".verdikt/flows/merged.yaml": flowText("- tool: gone"),
          ".verdikt/tools/gone.py": "print(1)\n",
        },
      });
      putFlows({
        merged: flowText("- tool: gone"),
        draft: flowText(...FIND_ADA),
      });

      const { flows } = await bed.queries.execute(
        new ListFlowsQuery({
          startRef: null,
          taskId: null,
          repoId: bed.repoId,
        }),
      );

      expect(
        flows.map(({ name, launchable, local }) => ({
          name,
          launchable,
          local: local !== null,
        })),
      ).toEqual([
        { name: "draft", launchable: true, local: true },
        { name: "merged", launchable: true, local: true },
      ]);
    });

    it("reads the tools once for all the flows, not once for each step", async () => {
      const steps = Array.from({ length: 5 }, (_, index) => [
        "- tool: clients/find",
        `  id: find-${String(index)}`,
        "  with: { client: Ada }",
      ]).flat();
      const read = vi.spyOn(bed.module.get(ToolService), "projectAt");
      putFlows({ one: flowText(...steps) });
      await problems();
      const forOne = read.mock.calls.length;

      read.mockClear();
      putFlows({
        one: flowText(...steps),
        two: flowText(...steps),
        three: flowText(...steps),
      });
      await problems();

      expect(forOne).toBeGreaterThan(0);
      expect(read.mock.calls.length).toBeLessThanOrEqual(forOne);
    });
  });

  describe("when the run reaches it", () => {
    it("announces the frozen version of the tool with its values, and goes on with its outputs once it ended", async () => {
      const runId = await launch(
        flowText("- skill: implement", ...FIND_ADA, "- skill: implement"),
      );

      expect(started).toMatchObject([
        {
          runId,
          seq: 1,
          taskId: TASK_ID,
          flow: "ship",
          stepId: "find",
          tool: { name: "clients/find", level: "project" },
          given: { kind: "named", values: { client: "Ada" } },
          shown: { kind: "named", values: { client: "Ada" } },
        },
      ]);

      await bed.module
        .get(FlowService)
        .scriptStepEnded({ runId, seq: 1, ...ENDED });

      const run = await storedRun(runId);
      expect(run.stepAt(1)).toMatchObject({
        status: "success",
        outputs: { id: "42" },
      });
      expect(run.currentStep()?.stepId).toBe("implement-2");
    });

    it("starts at once with confirm: true, which the call of the tool asks about", async () => {
      const runId = await launch(
        flowText("- skill: implement", ...FIND_ADA, "  confirm: true"),
      );

      expect((await storedRun(runId)).stepAt(1)?.status).toBe("running");
      expect(started).toMatchObject([
        { runId, seq: 1, confirm: true, declared: ["id"], lane: false },
      ]);
    });

    it("shows as suspended while the call of its tool asks, and lets its notify: script answer confirm:", async () => {
      const trust = bed.module.get(TrustService);
      await trust.approve({
        root: FLOW_BED_ROOT,
        script: "scripts/notify.sh",
        content: NOTIFY,
        fingerprint: trust.fingerprintOf(NOTIFY),
      });
      bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/notify.sh": NOTIFY });
      const runId = await launch(
        flowText(
          "- skill: implement",
          ...FIND_ADA,
          "  confirm: true",
          "  notify: ./scripts/notify.sh",
        ),
      );
      const [flows, tools] = [
        bed.module.get(FlowService),
        bed.module.get(ToolService),
      ];
      const caller = {
        kind: "flow" as const,
        taskId: TASK_ID,
        runId,
        stepSeq: 1,
        attempt: 0,
        flow: "ship",
      };
      const asks = vi.spyOn(tools, "flowQuestions");
      const answers = vi
        .spyOn(tools, "answer")
        .mockResolvedValue({ outcome: "done" });
      const events = bed.module.get(EventBus);
      const opened: FlowAskOpenedEvent["props"][] = [];
      const closed: FlowAskClosedEvent["props"][] = [];
      events
        .pipe(ofType(FlowAskOpenedEvent))
        .subscribe(({ props }) => opened.push(props));
      events
        .pipe(ofType(FlowAskClosedEvent))
        .subscribe(({ props }) => closed.push(props));
      async function shown() {
        const [run] = await flows.taskRuns([TASK_ID]);
        const steps = await flows.stepsOfRun(runId);
        const read = await flows.runStep({ runId, seq: 1 });
        return [
          run?.status,
          run?.steps.at(-1)?.status,
          steps?.steps[1]?.status,
          read?.run.status,
          read?.run.steps[1]?.status,
        ];
      }

      expect(new Set(await shown())).toEqual(new Set(["running"]));

      const question = { questionId: "q1", caller, request: "Run it?" };
      asks.mockReturnValue([{ ...question, kind: "confirm" }]);
      events.publish(new ToolQuestionOpenedEvent(question));
      await vi.waitFor(() => {
        expect(opened).toHaveLength(1);
      });

      expect(new Set(await shown())).toEqual(new Set(["suspended"]));
      expect(opened[0]).toMatchObject({
        askId: `${runId}/1`,
        script: { path: "scripts/notify.sh" },
        input: { ask: "confirm", question: "Run it?", step: "find" },
      });
      await expect(flows.openAsks(TASK_ID)).resolves.toEqual([
        { askId: `${runId}/1`, question: "Run it?" },
      ]);

      const relay = {
        runId,
        seq: 1,
        answerer: {
          kind: "script" as const,
          by: "@ana",
          via: null,
          note: null,
          script: "scripts/notify.sh",
        },
      };
      await expect(
        flows.relayAnswer({ ...relay, choice: "maybe" }),
      ).resolves.toBe("unknown-choice");
      await expect(
        flows.relayAnswer({ ...relay, choice: "reject" }),
      ).resolves.toBe("answered");
      expect(answers).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ questionId: "q1", answer: "no" }),
      );

      asks.mockReturnValue([]);
      events.publish(new ToolQuestionClosedEvent({ questionId: "q1", caller }));
      await vi.waitFor(() => {
        expect(closed).toMatchObject([{ askId: `${runId}/1` }]);
      });
      await expect(
        flows.relayAnswer({ ...relay, choice: "approve" }),
      ).resolves.toBe("closed");
      expect(new Set(await shown())).toEqual(new Set(["running"]));
    });

    describe("with a budget of minutes for a variant", () => {
      const MINUTE = 60_000;
      const BUDGET = flowText(
        "- skill: implement",
        "- tool: clients/find",
        "  with: { client: '${{ item }}' }",
        "  foreach:",
        "    - { label: Ada, budget: { minutes: 5 } }",
        "    - Bob",
        "- choose: '${{ steps.find.outputs }}'",
        "  id: pick",
        "  ask: Which one?",
      );
      const CALLING = flowText(
        "- skill: implement",
        "- flow: /inner",
        "  id: try",
        "  foreach:",
        "    - { label: Ada, budget: { minutes: 5 } }",
        "    - Bob",
        "- choose: '${{ steps.try.outputs }}'",
        "  id: pick",
        "  ask: Which one?",
      );

      async function variantStarted(): Promise<{
        runId: string;
        seq: number;
        question: ToolQuestionOpenedEvent["props"];
      }> {
        const runId = await launch(BUDGET);
        const seq = await vi.waitFor(() => {
          const [step] = started;
          if (step === undefined) throw new Error("no variant has started");
          return step.seq;
        });
        return {
          runId,
          seq,
          question: {
            questionId: "q1",
            caller: {
              kind: "flow",
              taskId: TASK_ID,
              runId,
              stepSeq: seq,
              attempt: 0,
              flow: "ship",
            },
            request: "Run it?",
          },
        };
      }

      it("does not count the time its question waits for an answer", async () => {
        const { runId, seq, question } = await variantStarted();
        const events = bed.module.get(EventBus);
        bed.clock.advance(MINUTE);

        events.publish(new ToolQuestionOpenedEvent(question));
        bed.clock.advance(60 * MINUTE);
        await expect(reachedAt(runId, seq)).resolves.toBeNull();
        events.publish(new ToolQuestionClosedEvent(question));
        bed.clock.advance(3 * MINUTE);
        await expect(reachedAt(runId, seq)).resolves.toBeNull();

        bed.clock.advance(MINUTE);
        await vi.waitFor(async () => {
          expect(await reachedAt(runId, seq)).toEqual(bed.clock.now());
        });
      });

      it("does not count the time the questions of a sub-flow it plays wait, one or several at once", async () => {
        const runId = await launch(CALLING, { inner: flowText(...FIND_ADA) });
        const asking = await vi.waitFor(() => {
          const [step] = started;
          if (step === undefined) throw new Error("no variant has started");
          return step;
        });
        expect(asking.runId).not.toBe(runId);
        const seq = (await storedRun(asking.runId)).parent()?.seq ?? 0;
        const question = (questionId: string, stepSeq: number) => ({
          questionId,
          caller: {
            kind: "flow" as const,
            taskId: TASK_ID,
            runId: asking.runId,
            stepSeq,
            attempt: 0,
            flow: "inner",
          },
          request: "Run it?",
        });
        const events = bed.module.get(EventBus);
        bed.clock.advance(MINUTE);

        events.publish(new ToolQuestionOpenedEvent(question("q1", 0)));
        events.publish(new ToolQuestionOpenedEvent(question("q2", 1)));
        await expect(reachedAt(runId, seq)).resolves.toBeNull();
        bed.clock.advance(60 * MINUTE);
        await expect(reachedAt(runId, seq)).resolves.toBeNull();
        events.publish(new ToolQuestionClosedEvent(question("q1", 0)));
        bed.clock.advance(60 * MINUTE);
        await expect(reachedAt(runId, seq)).resolves.toBeNull();
        events.publish(new ToolQuestionClosedEvent(question("q2", 1)));
        bed.clock.advance(3 * MINUTE);
        await expect(reachedAt(runId, seq)).resolves.toBeNull();

        bed.clock.advance(MINUTE);
        await vi.waitFor(async () => {
          expect(await reachedAt(runId, seq)).toEqual(bed.clock.now());
        });
      });
    });

    it("is interrupted when the app starts again, and starts again only when asked", async () => {
      const runId = await launch(flowText("- skill: implement", ...FIND_ADA));
      expect(started).toHaveLength(1);

      await bed.module.get(FlowRunRecoveryService).recovered(runId);

      expect((await storedRun(runId)).stepAt(1)?.status).toBe("interrupted");
      expect(started).toHaveLength(1);

      await bed.module.get(FlowService).rerunStep({ runId, seq: 1 });

      expect(started).toHaveLength(2);
      expect(started[1]).toMatchObject({ seq: 1, attempt: 1 });

      const flows = bed.module.get(FlowService);
      await flows.scriptStepEnded({ runId, seq: 1, attempt: 0, ...ENDED });
      expect((await storedRun(runId)).stepAt(1)?.status).toBe("running");
      await flows.scriptStepEnded({ runId, seq: 1, attempt: 1, ...ENDED });
      expect((await storedRun(runId)).stepAt(1)?.status).toBe("success");
    });
  });

  it("gives the tool of a step the trust of its own flow alone, a sub-flow's included", async () => {
    const runId = await launch(
      flowText("- skill: implement", ...FIND_ADA, "- flow: kid"),
      { kid: `trust-tools: true\n${flowText(...FIND_ADA)}` },
    );
    await vi.waitFor(() => {
      expect(started).toHaveLength(1);
    });
    await bed.module.get(FlowService).scriptStepEnded({
      ...ENDED,
      runId,
      seq: 1,
      attempt: 0,
      failure: null,
      stopped: false,
    });

    await vi.waitFor(() => {
      expect(started).toHaveLength(2);
    });
    const trusts = await Promise.all(
      started.map(async (step) => {
        const rules = await bed.module
          .get(FlowService)
          .stepToolRulesOf(step.runId, step.tool.name);
        return [step.flow, rules.flowTrusts];
      }),
    );
    expect(trusts).toEqual([
      ["ship", false],
      ["kid", true],
    ]);
  });
});
