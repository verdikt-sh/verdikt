import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowScriptsNotTrustedException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FlowTaskRead } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ToolTrust } from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import {
  FlowService,
  type FlowLaunchFrom,
} from "@repo/core/modules/flow/flow.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SECOND_SESSION = "0190a3c2-7b1e-7c00-8000-0000000000aa";
const BRANCH = "refs/remotes/origin/ada/videos";
const FLOWS = ".verdikt/flows";
const TOOLS = ".verdikt/tools";

const CHOICES = {
  model: "opus",
  effort: "high" as const,
  permissionMode: "accept-edits" as const,
  fastMode: false,
};

const LINE = "trust-tools: true\n";
const FETCH = "version: 2\nsteps:\n  - skill: implement\n  - tool: fetch\n";
const TRUSTING = `${LINE}${FETCH}`;
const TOOL = "# Fetch the videos.\n# confirm: once\nprint(1)\n";
const TOOL_AFTER = "# Fetch the videos.\nprint(2)\n";

type Tree = Record<string, string>;

function treeOf(flow: string | null, more: Tree = {}): Tree {
  return {
    ...(flow === null ? {} : { [`${FLOWS}/videos.yaml`]: flow }),
    [`${TOOLS}/fetch.py`]: TOOL,
    ".claude/skills/implement/SKILL.md": "",
    ...more,
  };
}

describe("a flow that trusts its tools, at the launch", () => {
  let bed: FlowBed;
  let flows: FlowService;
  let commits: number;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    commits = 0;
    for (const root of [FLOW_BED_ROOT, FAKE_HOME]) {
      bed.skillDisk.put(`${root}/.claude/skills`, [
        { folder: "implement", text: "" },
      ]);
    }
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      branches: ["main"],
      remotes: { origin: ["main", "ada/videos"] },
      current: "ada/videos",
    });
    onMain(TRUSTING);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function onMain(flow: string | null, more: Tree = {}): void {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT,
      tree: treeOf(flow, more),
    });
  }

  function onBranch(flow: string, more: Tree = {}): void {
    commits += 1;
    bed.git.commitBranch({
      root: FLOW_BED_ROOT,
      ref: BRANCH,
      commit: String(commits).padStart(40, "b"),
      tree: treeOf(flow, more),
    });
  }

  function asking(
    more: {
      prompt?: string;
      from?: FlowLaunchFrom | FlowTaskRead;
      taskId?: string;
      startRef?: string;
    } = {},
  ) {
    return {
      startRef: null,
      inputs: null,
      from: "base" as const,
      taskId: null,
      repoId: bed.repoId,
      prompt: "/videos",
      choices: CHOICES,
      ...more,
    };
  }

  async function askedAt(more: Parameters<typeof asking>[0] = {}) {
    const { flowTrusts, tools } = await flows.prepare(asking(more));
    return {
      trusts: flowTrusts,
      tools: tools?.questions.map(({ name }) => name) ?? [],
    };
  }

  function putMine(text: string): void {
    bed.flowDisk.put(`${FAKE_HOME}/${FLOWS}`, [{ name: "mine", text }]);
  }

  async function trust(more: Parameters<typeof asking>[0] = {}) {
    const { flowTrusts } = await flows.prepare(asking(more));
    return flows.trust({ ...asking(more), questions: [], flowTrusts });
  }

  async function start({
    prompt = "/videos",
    from = "base",
    startRef = null,
    askToolsOf = [],
    withoutTools = [],
  }: {
    prompt?: string;
    from?: FlowLaunchFrom;
    startRef?: string | null;
    askToolsOf?: string[];
    withoutTools?: string[];
  } = {}): Promise<void> {
    await createFlowTask(bed, {
      startRef,
      orgId: null,
      id: TASK_ID,
      prompt,
      inputs: null,
      from,
      askToolsOf,
      withoutTools,
      session: firstSessionOf(TASK_ID),
    });
  }

  async function worktree(): Promise<string> {
    const place = await vi.waitFor(async () => {
      const ready = await bed.module.get(WorktreeService).placeOf(TASK_ID);
      if (ready === null) throw new Error("the worktree is not ready");
      return ready;
    });
    return place.path;
  }

  async function toolTrusts(): Promise<(ToolTrust | null)[]> {
    const runs = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .ofTasks([TASK_ID]);
    return runs.map(({ snapshot }) => snapshot.toolTrust);
  }

  it("asks nothing when the line is on main, and freezes the trust with the confirm: of each tool", async () => {
    await expect(askedAt()).resolves.toEqual({ trusts: [], tools: [] });

    await start();

    await expect(toolTrusts()).resolves.toMatchObject([
      { confirms: { fetch: "once" }, yeses: [] },
    ]);
  });

  it("asks for the tools of a flow without the line, and freezes no trust", async () => {
    onMain(FETCH);

    await expect(askedAt()).resolves.toEqual({ trusts: [], tools: ["fetch"] });
    const { tools } = await flows.prepare(asking());
    await flows.trust({
      ...asking(),
      questions: [],
      tools: tools?.questions ?? [],
    });
    await start();

    await expect(toolTrusts()).resolves.toEqual([null]);
  });

  it("asks once per version of the file when only the branch it starts from has the line", async () => {
    onMain(FETCH);
    onBranch(TRUSTING);
    const there = { startRef: BRANCH };

    const { trusts, tools } = await askedAt(there);

    expect(trusts).toMatchObject([
      {
        flow: "videos",
        level: "project",
        path: ".verdikt/flows/videos.yaml",
        reason: "branch",
        base: "origin/main",
        content: TRUSTING,
        diff: { added: 1, removed: 0 },
        tools: ["fetch"],
      },
    ]);
    expect(tools).toEqual(["fetch"]);
    await expect(start(there)).rejects.toBeInstanceOf(
      FlowScriptsNotTrustedException,
    );

    await expect(trust(there)).resolves.toBe(1);
    await expect(askedAt(there)).resolves.toEqual({ trusts: [], tools: [] });

    onBranch(`${TRUSTING}description: Other\n`);
    expect((await askedAt(there)).trusts).toMatchObject([
      { reason: "branch", tools: ["fetch"] },
    ]);
  });

  it("does not count a yes given to another version of the file", async () => {
    onMain(FETCH);
    onBranch(TRUSTING);
    const there = { startRef: BRANCH };
    const { flowTrusts } = await flows.prepare(asking(there));
    onBranch(`${TRUSTING}description: Other\n`);

    await expect(
      flows.trust({ ...asking(there), questions: [], flowTrusts }),
    ).resolves.toBe(0);
    expect((await askedAt(there)).trusts).toHaveLength(1);
  });

  it("asks for its tools instead when that is the answer, and then trusts none of them", async () => {
    onMain(FETCH);
    onBranch(TRUSTING);
    const there = { startRef: BRANCH };

    await expect(
      start({ ...there, askToolsOf: ["videos"] }),
    ).rejects.toBeInstanceOf(FlowScriptsNotTrustedException);
    await expect(taskTitles(bed)).resolves.toEqual([]);

    const { tools } = await flows.prepare(asking(there));
    await flows.trust({
      ...asking(there),
      questions: [],
      tools: tools?.questions ?? [],
    });
    await start({ ...there, askToolsOf: ["videos"] });

    await expect(toolTrusts()).resolves.toEqual([null]);
  });

  it("starts without its tools when that is the answer, and trusts none of them", async () => {
    const advised =
      "version: 2\nsteps:\n  - skill: implement\n    tools: [fetch]\n";
    onMain(advised);
    onBranch(`${LINE}${advised}`);

    await start({
      startRef: BRANCH,
      askToolsOf: ["videos"],
      withoutTools: ["fetch"],
    });

    await expect(toolTrusts()).resolves.toEqual([null]);
    await expect(
      bed.module.get(ToolService).leftOutOf(TASK_ID),
    ).resolves.toEqual(["fetch"]);
  });

  it("follows the answer when main gets the line while the question is open", async () => {
    await start({ askToolsOf: ["videos"] });

    await expect(toolTrusts()).resolves.toEqual([null]);
  });

  it.each([
    { why: "main has no such file", main: null },
    { why: "main has a file that does not read", main: `${LINE}steps: [\n` },
    { why: "main says false", main: `trust-tools: false\n${FETCH}` },
  ])("asks when $why", async ({ main }) => {
    onMain(main);
    onBranch(TRUSTING);

    expect((await askedAt({ startRef: BRANCH })).trusts).toHaveLength(1);
  });

  it("asks when the file on main cannot be read", async () => {
    const read = bed.git.treeFile.bind(bed.git);
    vi.spyOn(bed.git, "treeFile").mockImplementation((input) =>
      input.path.startsWith(FLOWS)
        ? Promise.reject(new Error("no object"))
        : read(input),
    );

    expect((await askedAt()).trusts).toMatchObject([
      { reason: "branch", diff: null },
    ]);
  });

  it("asks when the repository has no remote", async () => {
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: null,
      current: "main",
    });
    bed.flowDisk.put(`${FLOW_BED_ROOT}/${FLOWS}`, [
      { name: "videos", text: TRUSTING },
    ]);
    bed.toolDisk.put(`${FLOW_BED_ROOT}/${TOOLS}/fetch.py`, TOOL);

    expect((await askedAt()).trusts).toMatchObject([
      { reason: "local", base: null, branch: null, tools: ["fetch"] },
    ]);
  });

  it("asks for the local copy of a flow that alone has the line", async () => {
    onMain(FETCH);
    bed.git.forkAt({
      root: FLOW_BED_ROOT,
      commit: COMMIT,
      tree: treeOf(FETCH),
    });
    bed.flowDisk.put(`${FLOW_BED_ROOT}/${FLOWS}`, [
      { name: "videos", text: TRUSTING },
    ]);
    bed.toolDisk.put(`${FLOW_BED_ROOT}/${TOOLS}/fetch.py`, TOOL);

    expect((await askedAt({ from: "local" })).trusts).toMatchObject([
      { reason: "local", branch: null },
    ]);
    await expect(askedAt()).resolves.toMatchObject({ trusts: [] });
  });

  it("asks once per version for a personal flow", async () => {
    const mine = { prompt: "/mine" };
    putMine(TRUSTING);

    expect((await askedAt(mine)).trusts).toMatchObject([
      {
        flow: "mine",
        level: "personal",
        reason: "personal",
        path: "~/.verdikt/flows/mine.yaml",
        diff: null,
        tools: ["fetch"],
      },
    ]);
    await trust(mine);
    await expect(askedAt(mine)).resolves.toEqual({ trusts: [], tools: [] });

    putMine(`${TRUSTING}description: Other\n`);
    expect((await askedAt(mine)).trusts).toMatchObject([
      { reason: "personal", diff: { added: 1, removed: 0 } },
    ]);
  });

  it("asks once about the tools of a branch that differ from main, though main has the line, even those no step names", async () => {
    onBranch(TRUSTING, {
      [`${TOOLS}/fetch.py`]: TOOL_AFTER,
      [`${TOOLS}/upload.py`]: "print(1)\n",
    });
    const there = { startRef: BRANCH };

    const { trusts, tools } = await askedAt(there);

    expect(trusts).toMatchObject([
      { reason: "tools", diff: null, tools: ["fetch", "upload"] },
    ]);
    expect(tools).toEqual(["fetch", "upload"]);

    await trust(there);
    await expect(askedAt(there)).resolves.toEqual({ trusts: [], tools: [] });

    onBranch(TRUSTING, { [`${TOOLS}/upload.py`]: "print(3)\n" });
    expect((await askedAt(there)).trusts).toMatchObject([
      { reason: "tools", tools: ["fetch", "upload"] },
    ]);
  });

  it("keeps the tools new out of the flow", async () => {
    onMain(FETCH, { [`${FLOWS}/other.yaml`]: FETCH });
    onBranch(TRUSTING, { [`${FLOWS}/other.yaml`]: FETCH });
    await trust({ startRef: BRANCH });

    await expect(
      askedAt({ startRef: BRANCH, prompt: "/other" }),
    ).resolves.toEqual({ trusts: [], tools: ["fetch"] });
    await expect(
      askedAt({ startRef: BRANCH, prompt: "fix the logout" }),
    ).resolves.toEqual({ trusts: [], tools: ["fetch"] });
  });

  it("does not lend its trust to a sub-flow, nor take that of one", async () => {
    onMain(null, {
      [`${FLOWS}/child.yaml`]: FETCH,
      [`${FLOWS}/parent.yaml`]: `${LINE}version: 2\nsteps:\n  - flow: child\n`,
      [`${FLOWS}/trusted.yaml`]: TRUSTING,
      [`${FLOWS}/plain.yaml`]:
        "version: 2\nsteps:\n  - flow: trusted\n  - tool: upload\n",
      [`${TOOLS}/upload.py`]: "print(1)\n",
    });

    await expect(askedAt({ prompt: "/parent" })).resolves.toEqual({
      trusts: [],
      tools: ["fetch"],
    });
    await expect(askedAt({ prompt: "/plain" })).resolves.toEqual({
      trusts: [],
      tools: ["upload"],
    });
  });

  it("still asks for the scripts the flow runs", async () => {
    onMain(`${TRUSTING}  - run: ./scripts/test.sh\n`, {
      "scripts/test.sh": "#!/bin/sh\n",
      ".verdikt/launch.sh": "#!/bin/sh\n",
    });

    const { questions, flowTrusts } = await flows.prepare(asking());

    expect(flowTrusts).toEqual([]);
    expect(questions.map(({ script }) => script).toSorted()).toEqual([
      ".verdikt/launch.sh",
      "scripts/test.sh",
    ]);
  });

  describe("when an agent writes the line in the worktree of its task", () => {
    beforeEach(async () => {
      onMain(FETCH);
      const { tools } = await flows.prepare(asking());
      await flows.trust({
        ...asking(),
        questions: [],
        tools: tools?.questions ?? [],
      });
      await start();
      const path = await worktree();
      bed.flowDisk.put(`${path}/${FLOWS}`, [
        { name: "videos", text: TRUSTING },
      ]);
      bed.skillDisk.put(`${path}/.claude/skills`, [
        { folder: "implement", text: "" },
      ]);
      bed.toolDisk.put(`${path}/${TOOLS}/fetch.py`, TOOL_AFTER);
    });

    it("earns nothing for the run that goes on", async () => {
      await expect(toolTrusts()).resolves.toEqual([null]);
      await expect(
        flows.toolRulesOf(firstSessionOf(TASK_ID).id, "fetch"),
      ).resolves.toEqual({ flowTrusts: false, confirmAtStart: "none" });
    });

    it("earns nothing for the next launch in that task without a question", async () => {
      const there = {
        taskId: TASK_ID,
        from: { kind: "worktree" as const, launched: null },
      };

      expect((await askedAt(there)).trusts).toMatchObject([
        { reason: "branch", tools: ["fetch"] },
      ]);
      await expect(
        addFlowSession(bed, {
          ...firstSessionOf(TASK_ID),
          id: SECOND_SESSION,
          taskId: TASK_ID,
          prompt: "/videos",
        }),
      ).rejects.toBeInstanceOf(FlowScriptsNotTrustedException);
    });
  });

  it("gives the trust to the scripts of its run, and to the session of a step while the step plays, and not to another session", async () => {
    await start();
    const { id } = firstSessionOf(TASK_ID);

    await expect(flows.toolRulesOf(id, "fetch")).resolves.toEqual({
      flowTrusts: true,
      confirmAtStart: "once",
    });
    const { runId = "" } = (await flows.run(id)) ?? {};
    await expect(flows.stepToolRulesOf(runId, "fetch")).resolves.toEqual({
      flowTrusts: true,
      confirmAtStart: "once",
    });
    await expect(
      flows.stepToolRulesOf("another run", "fetch"),
    ).resolves.toEqual({ flowTrusts: false, confirmAtStart: "none" });
    await expect(flows.toolRulesOf(id, "constructor")).resolves.toEqual({
      flowTrusts: true,
      confirmAtStart: "none",
    });
    await expect(flows.toolRulesOf(SECOND_SESSION, "fetch")).resolves.toEqual({
      flowTrusts: false,
      confirmAtStart: "none",
    });
  });
});
