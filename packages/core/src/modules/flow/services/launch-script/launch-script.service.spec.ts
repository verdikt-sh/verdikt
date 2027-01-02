import {
  FlowScriptsNotTrustedException,
  FlowScriptUnreadableException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  type FlowChoices,
  FlowService,
  type StartQuestion,
} from "@repo/core/modules/flow/flow.service";
import { BranchGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const LAUNCH_PATH = ".verdikt/launch.sh";
const LAUNCH = "#!/bin/sh\npnpm install\n";
const LAUNCH_ON_BRANCH = "#!/bin/sh\npnpm install --offline\n";
const CHECK = "#!/bin/sh\nexit 0\n";
const BRANCH = "refs/remotes/origin/release";
const BASE_COMMIT = "a".repeat(40);
const BRANCH_COMMIT = "b".repeat(40);

const FLOW = "steps:\n  - run: ./scripts/check.sh\n";
const CHOICES: FlowChoices = {
  model: "opus",
  effort: "high",
  permissionMode: "accept-edits",
  fastMode: false,
};

function treeWith(launch: string): Record<string, string> {
  return {
    [LAUNCH_PATH]: launch,
    ".verdikt/flows/checked.yaml": FLOW,
    ".verdikt/flows/here.yaml": `task: false\n${FLOW}`,
    "scripts/check.sh": CHECK,
  };
}

describe("LaunchScriptService, through FlowService", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let trust: TrustService;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    trust = bed.module.get(TrustService);
    const root = FLOW_BED_ROOT;
    bed.git.addRepository({ root, remotes: { origin: ["main", "release"] } });
    bed.git.commitBase({ root, commit: BASE_COMMIT, tree: treeWith(LAUNCH) });
    bed.git.commitBranch({
      root,
      ref: BRANCH,
      commit: BRANCH_COMMIT,
      tree: treeWith(LAUNCH_ON_BRANCH),
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function asked(
    prompt: string,
    over: { startRef?: string | null; taskId?: string | null } = {},
  ) {
    return {
      repoId: bed.repoId,
      prompt,
      choices: CHOICES,
      inputs: null,
      from: "base" as const,
      startRef: null,
      taskId: null,
      ...over,
    };
  }

  async function accept(prompt: string, startRef: string | null = null) {
    const input = asked(prompt, { startRef });
    const { questions } = await flows.prepare(input);
    return flows.trust({ ...input, questions });
  }

  function start(prompt: string) {
    return createFlowTask(bed, {
      startRef: null,
      orgId: null,
      id: TASK_ID,
      prompt,
      inputs: null,
      from: "base",
      session: firstSessionOf(TASK_ID),
    });
  }

  function launchQuestion(over: Partial<StartQuestion> = {}): StartQuestion {
    return {
      role: "launch",
      level: "project",
      root: FLOW_BED_ROOT,
      script: LAUNCH_PATH,
      reason: "new",
      fingerprint: trust.fingerprintOf(LAUNCH),
      content: LAUNCH,
      diff: null,
      ...over,
    };
  }

  it("asks about launch.sh before the scripts of the flow", async () => {
    const { questions } = await flows.prepare(asked("/checked"));

    expect(questions).toEqual([
      launchQuestion(),
      expect.objectContaining({ role: "flow", script: "scripts/check.sh" }),
    ]);
  });

  it("asks about launch.sh alone for a prompt that starts no flow", async () => {
    await expect(flows.prepare(asked("fix the logout"))).resolves.toEqual({
      flow: null,
      permissionMode: null,
      refused: null,
      refusedOutside: false,
      missing: [],
      missingAgents: [],
      questions: [launchQuestion()],
      secrets: [],
      tools: null,
      flowTrusts: [],
      signIns: [],
    });
  });

  it.each(["/checked", "fix the logout"])(
    "asks nothing again once accepted (%s)",
    async (prompt) => {
      await accept(prompt);

      const { questions } = await flows.prepare(asked(prompt));

      expect(questions).toEqual([]);
    },
  );

  it.each(["/checked", "fix the logout"])(
    "asks again, with the diff, on a start branch that has another launch.sh (%s)",
    async (prompt) => {
      await accept(prompt);

      const { questions } = await flows.prepare(
        asked(prompt, { startRef: BRANCH }),
      );

      expect(questions).toEqual([
        launchQuestion({
          reason: "changed",
          content: LAUNCH_ON_BRANCH,
          fingerprint: trust.fingerprintOf(LAUNCH_ON_BRANCH),
          diff: trust.diffBetween(LAUNCH, LAUNCH_ON_BRANCH),
        }),
      ]);
    },
  );

  it.each(["/checked", "fix the logout"])(
    "approves no launch.sh that changed since the question, and asks again (%s)",
    async (prompt) => {
      const input = asked(prompt);
      const { questions } = await flows.prepare(input);
      bed.git.commitBase({
        root: FLOW_BED_ROOT,
        commit: "c".repeat(40),
        tree: treeWith(LAUNCH_ON_BRANCH),
      });

      await flows.trust({ ...input, questions });

      expect((await flows.prepare(input)).questions).toEqual([
        launchQuestion({
          content: LAUNCH_ON_BRANCH,
          fingerprint: trust.fingerprintOf(LAUNCH_ON_BRANCH),
        }),
      ]);
    },
  );

  it("asks nothing for a repository without a commit, whose worktree then says what is missing", async () => {
    vi.spyOn(bed.git, "baseRef").mockResolvedValue(null);
    vi.spyOn(bed.git, "head").mockResolvedValue(null);
    vi.spyOn(bed.git, "treeFile").mockResolvedValue({
      mode: "unread",
      bytes: null,
    });

    await expect(flows.prepare(asked("fix the logout"))).resolves.toMatchObject(
      { refused: null, questions: [] },
    );
  });

  it.each(["/checked", "fix the logout"])(
    "starts nothing when git cannot read launch.sh, rather than say there is nothing to ask (%s)",
    async (prompt) => {
      vi.spyOn(bed.git, "treeFile").mockRejectedValue(new Error("git died"));

      await expect(flows.prepare(asked(prompt))).rejects.toThrow(
        FlowScriptUnreadableException,
      );
    },
  );

  it("creates nothing for a flow while launch.sh is not accepted", async () => {
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/check.sh",
      content: CHECK,
      fingerprint: trust.fingerprintOf(CHECK),
    });

    await expect(start("/checked")).rejects.toThrow(
      FlowScriptsNotTrustedException,
    );
    expect(await taskTitles(bed)).toEqual([]);
  });

  it("starts the flow once both are accepted", async () => {
    await accept("/checked");

    const { flowStep } = await start("/checked");

    expect(flowStep).toMatchObject({ kind: "step", seq: 0 });
  });

  it("asks nothing about launch.sh in a task that exists, whose own worktree says", async () => {
    await accept("fix the logout");
    await start("fix the logout");
    await trust.revoke(FLOW_BED_ROOT);

    const { questions } = await flows.prepare(
      asked("fix the login", { taskId: TASK_ID }),
    );

    expect(questions).toEqual([]);
  });

  function isThereAt(startRef: string | null): Promise<boolean> {
    return flows.hasLaunchScript({ repoId: bed.repoId, startRef });
  }

  it("tells whether launch.sh is there at the branch the task starts from, not at another one", async () => {
    const root = FLOW_BED_ROOT;
    await expect(isThereAt(null)).resolves.toBe(true);
    bed.git.commitBase({
      root,
      commit: "c".repeat(40),
      tree: { "scripts/check.sh": CHECK },
    });

    await expect(isThereAt(null)).resolves.toBe(false);
    await expect(isThereAt(BRANCH)).resolves.toBe(true);
  });

  it("tells a launch.sh too big to ask about is there, since the worktree has it", async () => {
    vi.spyOn(bed.git, "treeFile").mockResolvedValue({
      mode: "file",
      bytes: null,
    });

    await expect(isThereAt(null)).resolves.toBe(true);
  });

  it("does not say launch.sh is missing when git cannot read the commit, or the branch is gone", async () => {
    await expect(isThereAt("refs/heads/gone")).rejects.toThrow(
      BranchGoneException,
    );
    vi.spyOn(bed.git, "treeFile").mockRejectedValue(new Error("git died"));

    await expect(isThereAt(null)).rejects.toThrow(
      FlowScriptUnreadableException,
    );
  });

  it("asks nothing about launch.sh for a flow that runs in the checkout", async () => {
    const { questions } = await flows.prepare(asked("/here"));

    expect(questions).toEqual([
      expect.objectContaining({ role: "flow", script: "scripts/check.sh" }),
    ]);
  });
});
