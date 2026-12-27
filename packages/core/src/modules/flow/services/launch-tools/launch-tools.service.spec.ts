import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FlowScriptGoneException,
  FlowScriptsNotTrustedException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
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
const TOOLS = ".verdikt/tools";
const FIND = "# Find a client.\n# secrets: [CRM_KEY]\nprint(1)\n";
const FIND_AFTER = "# Find a client.\n# secrets: [CRM_KEY]\nprint(2)\n";

const CHOICES = {
  model: "opus",
  effort: "high" as const,
  permissionMode: "accept-edits" as const,
  fastMode: false,
};

const FLOWS = {
  "find.yaml": "version: 2\nsteps:\n  - tool: clients/find\n",
  "advised.yaml":
    "version: 2\nsteps:\n  - skill: implement\n    tools: [clients]\n",
  "parent.yaml": "version: 2\nsteps:\n  - skill: implement\n  - flow: find\n",
  "mine.yaml": "version: 2\nsteps:\n  - tool: mine\n",
};

describe("the tools a launch asks about", () => {
  let bed: FlowBed;
  let flows: FlowService;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "implement", text: "" },
    ]);
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      current: "feat/ship",
    });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT,
      tree: {
        ...Object.fromEntries(
          Object.entries(FLOWS).map(([name, text]) => [
            `.verdikt/flows/${name}`,
            text,
          ]),
        ),
        [`${TOOLS}/clients/find.py`]: FIND,
        [`${TOOLS}/clients/_api.py`]: "KEY = 1\n",
        [`${TOOLS}/stats.sh`]: "echo 1\n",
        ".claude/skills/implement/SKILL.md": "",
      },
    });
    bed.toolDisk.put(`${FAKE_HOME}/${TOOLS}/mine.py`, "print(1)\n");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function asking(
    prompt: string,
    more: { from?: FlowLaunchFrom; taskId?: string } = {},
  ) {
    return {
      startRef: null,
      inputs: null,
      from: "base" as const,
      taskId: null,
      repoId: bed.repoId,
      prompt,
      choices: CHOICES,
      ...more,
    };
  }

  async function start(prompt: string, withoutTools: string[] = []) {
    await createFlowTask(bed, {
      startRef: null,
      orgId: null,
      id: TASK_ID,
      prompt,
      inputs: null,
      from: "base",
      withoutTools,
      session: firstSessionOf(TASK_ID),
    });
  }

  async function trustAll(prompt: string) {
    const { tools } = await flows.prepare(asking(prompt));
    return flows.trust({
      ...asking(prompt),
      questions: [],
      tools: tools?.questions ?? [],
    });
  }

  it("asks about the new tools a flow runs, with the text they are trusted by and the branch they are on", async () => {
    const { tools } = await flows.prepare(asking("/find"));

    expect(tools).toMatchObject({
      branch: "origin/main",
      canLeaveOut: false,
      questions: [
        {
          name: "clients/find",
          script: "clients/find.py",
          description: "Find a client.",
          language: "py",
          secrets: ["CRM_KEY"],
          helpers: ["clients/_api.py"],
          loadsOutside: false,
          reason: "new",
          diff: null,
        },
      ],
      secrets: [{ name: "CRM_KEY", ready: false }],
    });
    expect(tools?.questions[0]?.content).toContain("KEY = 1");
  });

  it("asks about the tools of a sub-flow, which it needs too", async () => {
    const { tools } = await flows.prepare(asking("/parent"));

    expect(tools?.questions.map(({ name }) => name)).toEqual(["clients/find"]);
    expect(tools?.canLeaveOut).toBe(false);
  });

  it("asks about the tools a skill step names, which the task can go without", async () => {
    const { tools } = await flows.prepare(asking("/advised"));

    expect(tools?.questions.map(({ name }) => name)).toEqual(["clients/find"]);
    expect(tools?.canLeaveOut).toBe(true);
  });

  it("does not ask about a personal tool, nor about a missing secret alone as if it blocked", async () => {
    expect((await flows.prepare(asking("/mine"))).tools).toBeNull();

    await trustAll("/find");
    await start("/find");

    await expect(taskTitles(bed)).resolves.toHaveLength(1);
  });

  it("asks a task started by hand about every new tool of its branch, and lets it go without them", async () => {
    const { flow, tools } = await flows.prepare(asking("fix the logout"));

    expect(flow).toBeNull();
    expect(tools?.questions.map(({ name }) => name)).toEqual([
      "clients/find",
      "stats",
    ]);
    expect(tools?.canLeaveOut).toBe(true);
  });

  it("trusts the versions shown and no other, then asks nothing more", async () => {
    const { tools } = await flows.prepare(asking("fix the logout"));
    const [find, stats] = tools?.questions ?? [];
    if (find === undefined || stats === undefined) {
      throw new Error("two tools should be asked about");
    }

    await expect(
      flows.trust({
        ...asking("fix the logout"),
        questions: [],
        tools: [find, { name: stats.name, fingerprint: "an older one" }],
      }),
    ).resolves.toBe(1);
    const asked = await flows.prepare(asking("fix the logout"));
    expect(asked.tools?.questions.map(({ name }) => name)).toEqual(["stats"]);
  });

  it("shows what changed since a version trusted before", async () => {
    await trustAll("/find");
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT.replace("abc", "def"),
      tree: {
        ".verdikt/flows/find.yaml": FLOWS["find.yaml"],
        [`${TOOLS}/clients/find.py`]: FIND_AFTER,
        [`${TOOLS}/clients/_api.py`]: "KEY = 1\n",
      },
    });

    const { tools } = await flows.prepare(asking("/find"));

    expect(tools?.questions).toMatchObject([
      { reason: "changed", diff: { added: 1, removed: 1 } },
    ]);
  });

  it("says when a tool names a file out of the tools folder, under a text that starts with its own file", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT.replace("abc", "def"),
      tree: {
        ".verdikt/flows/find.yaml": FLOWS["find.yaml"],
        [`${TOOLS}/clients/find.py`]: 'open("../../../secret")\n',
      },
    });

    const { tools } = await flows.prepare(asking("/find"));

    expect(tools?.questions).toMatchObject([
      {
        loadsOutside: true,
        content: '--- clients/find.py\nopen("../../../secret")\n',
      },
    ]);
  });

  it("knows a version trusted on the branch once it is in a folder, with what it loads beside it", async () => {
    const files = {
      [`${TOOLS}/clients/find.py`]: "import common\n",
      [`${TOOLS}/clients/common.py`]: "import big\n",
      [`${TOOLS}/clients/big.py`]: "a".repeat(300_000),
      [`${TOOLS}/clients/_api.py`]: "KEY = 1\n",
    };
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: COMMIT.replace("abc", "def"),
      tree: { ".verdikt/flows/find.yaml": FLOWS["find.yaml"], ...files },
    });
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "draft", text: FLOWS["find.yaml"] },
    ]);
    for (const [path, content] of Object.entries(files)) {
      bed.toolDisk.put(`${FLOW_BED_ROOT}/${path}`, content);
    }
    const local = asking("/draft", { from: "local" });
    expect((await flows.prepare(local)).tools?.questions).toHaveLength(1);

    await trustAll("/find");

    expect((await flows.prepare(local)).tools?.questions ?? []).toEqual([]);
  });

  it("starts nothing while a tool of the flow is not trusted, even left out when a step needs it", async () => {
    await expect(start("/find")).rejects.toBeInstanceOf(
      FlowScriptsNotTrustedException,
    );
    await expect(start("/find", ["clients/find"])).rejects.toBeInstanceOf(
      FlowScriptsNotTrustedException,
    );
    await expect(start("/advised")).rejects.toBeInstanceOf(
      FlowScriptsNotTrustedException,
    );
    await expect(taskTitles(bed)).resolves.toEqual([]);

    await start("/advised", ["clients/find"]);

    await expect(taskTitles(bed)).resolves.toHaveLength(1);
  });

  it("keeps the tools left out out of the task, until a later launch in it uses them", async () => {
    const tools = bed.module.get(ToolService);
    await start("/advised", ["clients/find"]);
    await expect(tools.leftOutOf(TASK_ID)).resolves.toEqual(["clients/find"]);

    await trustAll("/find");
    await addFlowSession(bed, {
      ...firstSessionOf(TASK_ID),
      id: "0190a3c2-7b1e-7c00-8000-0000000000aa",
      taskId: TASK_ID,
      prompt: "/find",
    });

    await expect(tools.leftOutOf(TASK_ID)).resolves.toEqual([]);
  });

  it("keeps the tools left out of a task started by hand out of it too", async () => {
    await start("fix the logout", ["stats"]);

    await expect(
      bed.module.get(ToolService).leftOutOf(TASK_ID),
    ).resolves.toEqual(["stats"]);
  });

  describe("from the local copy of a flow", () => {
    beforeEach(() => {
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        { name: "draft", text: FLOWS["find.yaml"] },
      ]);
      bed.toolDisk.put(`${FLOW_BED_ROOT}/${TOOLS}/clients/find.py`, FIND_AFTER);
      bed.toolDisk.put(
        `${FLOW_BED_ROOT}/${TOOLS}/clients/_api.py`,
        "KEY = 2\n",
      );
    });

    it("asks about the version of the folder, and brings its files into the worktree", async () => {
      const local = asking("/draft", { from: "local" });
      const { tools } = await flows.prepare(local);
      const launch = await flows.expand(local);
      if (launch === null) throw new Error("the flow did not expand");

      expect(tools?.questions[0]?.content).toContain("print(2)");
      expect(flows.broughtIn(launch)).toEqual([
        { path: `${TOOLS}/clients/find.py`, content: FIND_AFTER },
        { path: `${TOOLS}/clients/_api.py`, content: "KEY = 2\n" },
      ]);
    });

    it("keeps the version the task changed, and asks about that one", async () => {
      await start("fix the logout");
      const place = await vi.waitFor(async () => {
        const ready = await bed.module.get(WorktreeService).placeOf(TASK_ID);
        if (ready === null) throw new Error("the worktree is not ready");
        return ready;
      });
      bed.toolDisk.put(`${place.path}/${TOOLS}/clients/find.py`, "print(3)\n");
      const inTask = asking("/draft", { from: "local", taskId: TASK_ID });

      const { tools } = await flows.prepare(inTask);
      const launch = await flows.expand(inTask);
      if (launch === null) throw new Error("the flow did not expand");

      expect(tools?.questions[0]?.content).toBe(
        "--- clients/find.py\nprint(3)\n",
      );
      expect(flows.broughtIn(launch)).toEqual([]);
    });
  });

  describe("of a flow that runs on the checkout", () => {
    const HERE = {
      "find-here.yaml": `task: false\n${FLOWS["find.yaml"]}`,
      "advised-here.yaml": `task: false\n${FLOWS["advised.yaml"]}`,
    };

    beforeEach(() => {
      bed.git.commitBase({
        root: FLOW_BED_ROOT,
        commit: COMMIT.replace("abc", "def"),
        tree: {
          ...Object.fromEntries(
            Object.entries(HERE).map(([name, text]) => [
              `.verdikt/flows/${name}`,
              text,
            ]),
          ),
          [`${TOOLS}/clients/find.py`]: FIND,
          ".claude/skills/implement/SKILL.md": "",
        },
      });
      bed.toolDisk.put(`${FLOW_BED_ROOT}/${TOOLS}/clients/find.py`, FIND_AFTER);
    });

    it("asks about the file of the checkout, which is the one that runs, and trusts it", async () => {
      const { tools } = await flows.prepare(asking("/find-here"));
      expect(tools?.questions).toMatchObject([
        {
          name: "clients/find",
          content: `--- clients/find.py\n${FIND_AFTER}`,
        },
      ]);

      await expect(trustAll("/find-here")).resolves.toBe(1);

      const again = await flows.prepare(asking("/find-here"));
      expect(again.tools?.questions ?? []).toEqual([]);
    });

    it("asks about every tool the checkout has under a name a step lets Claude use", async () => {
      bed.toolDisk.put(`${FLOW_BED_ROOT}/${TOOLS}/clients/new.py`, "new()\n");

      const { tools } = await flows.prepare(asking("/advised-here"));

      expect(
        tools?.questions.map(({ name, content }) => ({ name, content })),
      ).toEqual([
        {
          name: "clients/find",
          content: `--- clients/find.py\n${FIND_AFTER}`,
        },
        { name: "clients/new", content: "--- clients/new.py\nnew()\n" },
      ]);
    });

    it("does not start a flow whose tool the checkout does not have", async () => {
      bed.toolDisk.delete(`${FLOW_BED_ROOT}/${TOOLS}/clients/find.py`);

      await expect(flows.prepare(asking("/find-here"))).rejects.toBeInstanceOf(
        FlowScriptGoneException,
      );
      expect(
        (await flows.prepare(asking("/advised-here"))).tools?.questions ?? [],
      ).toEqual([]);
    });

    it("runs the personal tool of a name the checkout does not have, without a question", async () => {
      bed.toolDisk.delete(`${FLOW_BED_ROOT}/${TOOLS}/clients/find.py`);
      bed.toolDisk.put(`${FAKE_HOME}/${TOOLS}/clients/find.py`, "print(9)\n");

      expect((await flows.prepare(asking("/find-here"))).tools).toBeNull();
    });
  });

  it("keeps with the run the files it brought, as a stored run reads them back", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "draft", text: FLOWS["find.yaml"] },
    ]);
    bed.toolDisk.put(`${FLOW_BED_ROOT}/${TOOLS}/clients/find.py`, FIND_AFTER);
    const local = asking("/draft", { from: "local" });
    const { tools } = await flows.prepare(local);
    await flows.trust({
      ...local,
      questions: [],
      tools: tools?.questions ?? [],
    });
    await createFlowTask(bed, {
      startRef: null,
      orgId: null,
      id: TASK_ID,
      prompt: "/draft",
      inputs: null,
      from: "local",
      session: firstSessionOf(TASK_ID),
    });

    const [run] = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .ofTasks([TASK_ID]);

    expect(run?.snapshot.brought).toMatchObject([
      { path: `${TOOLS}/clients/find.py`, content: FIND_AFTER },
    ]);
    await expect(flows.broughtOf(TASK_ID)).resolves.toEqual([
      { path: `${TOOLS}/clients/find.py`, content: FIND_AFTER },
    ]);
  });
});
