import { DiscardLocalCommand } from "@repo/core/modules/flow/commands/discard-local/discard-local.command";
import {
  FlowLocalNotDiscardedException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  bootFlows,
  FAKE_HEAD,
  type FakeTree,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PROJECT_FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const PROJECT_SKILLS = `${FLOW_BED_ROOT}/.claude/skills`;
const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const SHIP = "steps:\n  - skill: review\n";
const WAIT = { timeout: 1000, interval: 5 };
const BUILD = "steps:\n  - run: ./scripts/build.sh\n";
const CHOICES = {
  model: "opus",
  effort: "high",
  permissionMode: "ask",
  fastMode: false,
} as const;

const MERGED: FakeTree = {
  ".verdikt/flows/ship.yaml": SHIP,
  ".claude/skills/review": { link: "../../.agents/skills/review" },
  ".agents/skills/review/SKILL.md": "---\ndescription: Reviews\n---\n",
};

describe("the project flows of a repo read at its base ref", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      current: "feat/ship",
    });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: MERGED,
    });
    bed.skillDisk.putFolder(`${PROJECT_SKILLS}/review`, {
      "SKILL.md": "---\ndescription: Reviews\n---\n",
    });
    bed.skillDisk.linkFolder(
      `${PROJECT_SKILLS}/review`,
      ".agents/skills/review",
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function localFiles(id: string) {
    const flow = await bed.queries.execute(
      new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
    );
    return flow?.localChanges?.files ?? [];
  }

  async function offered() {
    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ startRef: null, taskId: null, repoId: bed.repoId }),
    );
    return flows.map(({ name, launchable, local }) => ({
      name,
      launchable,
      local,
    }));
  }

  it("offers a flow merged on the base ref, and checks its steps against the base ref's skills, while the clone sits on a branch without either", async () => {
    await expect(offered()).resolves.toEqual([
      { name: "ship", launchable: true, local: null },
    ]);
  });

  it("says which ref and commit a flow was read from", async () => {
    const detail = await bed.queries.execute(
      new GetFlowQuery({
        startRef: null,
        taskId: null,
        id: `project:${FLOW_BED_ROOT}:ship`,
        from: "base",
      }),
    );

    expect(detail).toMatchObject({
      local: null,
      localChanges: null,
      source: { kind: "base", ref: "origin/main", commit: BASE_COMMIT },
      steps: [{ skill: "review", description: "Reviews", problem: null }],
    });
  });

  it("opens a flow without reading the repos it is not in", async () => {
    const other = await bed.addRepo({
      root: "/work/other",
      originHead: "origin/main",
    });
    const bases = vi.spyOn(bed.module.get(RepoService), "base");

    await bed.queries.execute(
      new GetFlowQuery({
        startRef: null,
        taskId: null,
        id: `project:${FLOW_BED_ROOT}:ship`,
        from: "base",
      }),
    );

    expect(other.root).toBe("/work/other");
    expect(bases.mock.calls).toEqual([
      [expect.objectContaining({ root: FLOW_BED_ROOT })],
    ]);
  });

  it("shows a flow of the working tree the base ref lacks as a local draft that still starts, checked against the skills of both", async () => {
    bed.skillDisk.put(PROJECT_SKILLS, [{ folder: "polish", text: "" }]);
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "ship", text: SHIP },
      { name: "tidy", text: "steps:\n  - skill: polish\n  - skill: review\n" },
    ]);

    await expect(offered()).resolves.toEqual([
      { name: "ship", launchable: true, local: null },
      {
        name: "tidy",
        launchable: true,
        local: { files: 2, only: true, outdated: false, branch: "feat/ship" },
      },
    ]);
    await expect(
      bed.queries.execute(
        new GetFlowQuery({
          startRef: null,
          taskId: null,
          id: `project:${FLOW_BED_ROOT}:tidy`,
          from: "base",
        }),
      ),
    ).resolves.toMatchObject({
      local: { files: 2, only: true, outdated: false, branch: "feat/ship" },
      source: { kind: "working-tree" },
      localChanges: {
        files: [
          { path: ".verdikt/flows/tidy.yaml", change: "new" },
          { path: ".claude/skills/polish/SKILL.md", change: "new" },
        ],
      },
    });
  });

  it("gives the local copy of a flow with its own steps and inputs when it is the version asked for", async () => {
    const id = `project:${FLOW_BED_ROOT}:ship`;
    bed.flowDisk.put(PROJECT_FLOWS, [
      {
        name: "ship",
        text: `description: Edited\ninputs:\n  who:\n    type: text\n    required: true\n${SHIP}  - skill: review\n    id: again\n`,
      },
    ]);

    const [base, local] = await Promise.all([
      bed.queries.execute(
        new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
      ),
      bed.queries.execute(
        new GetFlowQuery({ startRef: null, taskId: null, id, from: "local" }),
      ),
    ]);

    expect(base).toMatchObject({ description: null, stepCount: 1, inputs: [] });
    expect(local).toMatchObject({
      description: "Edited",
      stepCount: 2,
      inputs: [{ name: "who", required: true }],
      steps: [{ id: "review" }, { id: "again" }],
      local: { files: 1, only: false, outdated: false, branch: "feat/ship" },
      source: { kind: "base", ref: "origin/main" },
    });
    expect(local?.localChanges).toEqual(base?.localChanges);
  });

  it("keeps a flow edited in the working tree as merged, read from the base ref, beside its local copy and the lines that differ", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [
      {
        name: "ship",
        text: "description: Edited\nsteps:\n  - skill: review\n",
      },
    ]);

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(groups.flatMap((group) => group.flows)).toMatchObject([
      {
        name: "ship",
        description: null,
        local: { files: 1, only: false, outdated: false, branch: "feat/ship" },
      },
    ]);
    await expect(
      bed.queries.execute(
        new GetFlowQuery({
          startRef: null,
          taskId: null,
          id: `project:${FLOW_BED_ROOT}:ship`,
          from: "base",
        }),
      ),
    ).resolves.toMatchObject({
      source: { kind: "base", ref: "origin/main" },
      localChanges: {
        stepCount: 1,
        problem: null,
        files: [
          {
            path: ".verdikt/flows/ship.yaml",
            change: "changed",
            diff: {
              added: 1,
              removed: 0,
              lines: expect.arrayContaining([
                expect.objectContaining({
                  change: "added",
                  text: "description: Edited",
                }),
              ]),
            },
          },
        ],
      },
    });
  });

  it("launches the base flow by default, and the local copy when asked", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [
      {
        name: "ship",
        text: "description: Edited\nsteps:\n  - skill: review\n",
      },
    ]);
    const flows = bed.module.get(FlowService);

    const fromBase = await flows.expand({
      startRef: null,
      repoId: bed.repoId,
      prompt: "/ship",
      choices: CHOICES,
      inputs: null,
      from: "base",
      taskId: null,
    });
    const fromLocal = await flows.expand({
      startRef: null,
      repoId: bed.repoId,
      prompt: "/ship",
      choices: CHOICES,
      inputs: null,
      from: "local",
      taskId: null,
    });

    expect(fromBase?.source).toEqual({
      kind: "base",
      ref: "origin/main",
      commit: BASE_COMMIT,
    });
    expect(fromLocal?.source).toEqual({ kind: "working-tree" });
  });

  it("launches a local draft with the local copy of the flow it runs, from wherever it starts", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "ship", text: `${SHIP}  - skill: review\n    id: again\n` },
      { name: "release", text: "steps:\n  - flow: /ship\n" },
    ]);
    const flows = bed.module.get(FlowService);

    const launches = await Promise.all(
      (["base", "local"] as const).map((from) =>
        flows.expand({
          startRef: null,
          repoId: bed.repoId,
          prompt: "/release",
          choices: CHOICES,
          inputs: null,
          from,
          taskId: null,
        }),
      ),
    );

    for (const launch of launches) {
      expect(launch?.flow.steps).toMatchObject([
        {
          kind: "flow",
          flow: {
            source: { kind: "working-tree" },
            steps: [{ id: "review" }, { id: "again" }],
          },
        },
      ]);
    }
  });

  it("makes a local copy of a flow whose script differs from the base ref, and puts it back on discard", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: {
        ".verdikt/flows/build.yaml": BUILD,
        "scripts/build.sh": "echo base\n",
      },
    });
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "build", text: BUILD }]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/build.sh": "echo local\n",
      "scripts/new.sh": "echo new\n",
    });
    const id = `project:${FLOW_BED_ROOT}:build`;

    await expect(offered()).resolves.toEqual([
      {
        name: "build",
        launchable: true,
        local: { files: 1, only: false, outdated: false, branch: "feat/ship" },
      },
    ]);
    await expect(
      bed.commands.execute(
        new DiscardLocalCommand({ id, files: await localFiles(id) }),
      ),
    ).resolves.toEqual({ restored: 1, deleted: 0, kept: 0 });
    expect(bed.git.restored).toEqual([
      { root: FLOW_BED_ROOT, commit: BASE_COMMIT, paths: ["scripts/build.sh"] },
    ]);
  });

  it("makes a local copy of a flow whose skill differs from the base ref, names its files where git holds them, and puts them back on discard", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "ship", text: SHIP }]);
    bed.skillDisk.putFolder(`${PROJECT_SKILLS}/review`, {
      "SKILL.md": "---\ndescription: Reviews twice\n---\n",
      "lib/run.sh": "echo",
      "lib/run.log": "noise",
    });
    bed.skillDisk.linkFolder(
      `${PROJECT_SKILLS}/review`,
      ".agents/skills/review",
    );
    bed.git.ignore(FLOW_BED_ROOT, [".agents/skills/review/lib/run.log"]);
    const id = `project:${FLOW_BED_ROOT}:ship`;

    await expect(offered()).resolves.toEqual([
      {
        name: "ship",
        launchable: true,
        local: { files: 2, only: false, outdated: false, branch: "feat/ship" },
      },
    ]);
    await expect(
      bed.queries.execute(
        new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
      ),
    ).resolves.toMatchObject({
      steps: [{ skill: "review", description: "Reviews" }],
      localChanges: {
        files: [
          { path: ".agents/skills/review/lib/run.sh", change: "new" },
          { path: ".agents/skills/review/SKILL.md", change: "changed" },
        ],
      },
    });
    await expect(
      bed.queries.execute(
        new GetFlowQuery({ startRef: null, taskId: null, id, from: "local" }),
      ),
    ).resolves.toMatchObject({
      steps: [{ skill: "review", description: "Reviews twice" }],
    });
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      ".agents/skills/review/lib/run.sh": "echo",
    });
    await expect(
      bed.commands.execute(
        new DiscardLocalCommand({ id, files: await localFiles(id) }),
      ),
    ).resolves.toEqual({ restored: 1, deleted: 1, kept: 0 });
    expect(bed.git.restored).toEqual([
      {
        root: FLOW_BED_ROOT,
        commit: BASE_COMMIT,
        paths: [".agents/skills/review/SKILL.md"],
      },
    ]);
  });

  it("says a skill the working tree lacks is deleted there, as it does a script, and refuses to run from there", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "ship", text: SHIP }]);
    bed.skillDisk.putFolder(`${PROJECT_SKILLS}/review`, {});
    const id = `project:${FLOW_BED_ROOT}:ship`;

    await expect(offered()).resolves.toMatchObject([
      { name: "ship", launchable: true, local: { files: 1, only: false } },
    ]);
    const flow = await bed.queries.execute(
      new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
    );
    expect(flow?.localChanges).toMatchObject({
      files: [{ path: ".agents/skills/review/SKILL.md", change: "deleted" }],
      problem: expect.stringContaining("review"),
    });
  });

  it("watches the skills a project flow runs, so an edit of one alone shows as a local change", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "ship", text: SHIP }]);
    bed.skillDisk.putFolder(`${PROJECT_SKILLS}/review`, {
      "SKILL.md": "---\ndescription: Reviews\n---\n",
    });
    bed.skillDisk.linkFolder(
      `${PROJECT_SKILLS}/review`,
      ".agents/skills/review",
    );
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchCatalog({ signal: stop.signal });
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toEqual(
        expect.arrayContaining([
          PROJECT_SKILLS,
          `${FLOW_BED_ROOT}/.agents/skills/review`,
        ]),
      );
    }, WAIT);

    bed.watcher.write(`${FLOW_BED_ROOT}/.agents/skills/review/SKILL.md`);

    await expect(first).resolves.toEqual({ done: false, value: {} });
    stop.abort();
  });

  it("refuses to discard a local draft, which has no base to put back, and keeps its file", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "ship", text: SHIP },
      { name: "tidy", text: "steps:\n  - skill: review\n" },
    ]);
    const id = `project:${FLOW_BED_ROOT}:tidy`;

    await expect(
      bed.commands.execute(
        new DiscardLocalCommand({ id, files: await localFiles(id) }),
      ),
    ).rejects.toThrow(FlowLocalNotDiscardedException);
    expect((await offered()).map(({ name }) => name)).toEqual(["ship", "tidy"]);
  });

  it("refuses to discard a flow with no local copy", async () => {
    await expect(
      bed.commands.execute(
        new DiscardLocalCommand({
          id: `project:${FLOW_BED_ROOT}:ship`,
          files: [],
        }),
      ),
    ).rejects.toThrow(FlowNotFoundException);
  });

  it("checks a flow merged on the base ref against the base ref's skills only, not the working tree's", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: { ".verdikt/flows/ship.yaml": SHIP },
    });
    bed.skillDisk.put(PROJECT_SKILLS, [{ folder: "review", text: "" }]);

    await expect(offered()).resolves.toEqual([
      { name: "ship", launchable: false, local: null },
    ]);
  });

  it("offers a flow that runs another flow, and lists one whose flow: step cannot run with its reason, not launchable, on the step of its detail", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: {
        ...MERGED,
        ".verdikt/flows/release.yaml": "steps:\n  - flow: /ship\n",
        ".verdikt/flows/broken.yaml": "steps:\n  - flow: /missing\n",
        ".verdikt/flows/nested.yaml": "steps:\n  - flow: /release\n",
      },
    });

    await expect(offered()).resolves.toEqual([
      { name: "broken", launchable: false, local: null },
      { name: "nested", launchable: false, local: null },
      { name: "release", launchable: true, local: null },
      { name: "ship", launchable: true, local: null },
    ]);
    await expect(
      bed.queries.execute(
        new GetFlowQuery({
          startRef: null,
          taskId: null,
          id: `project:${FLOW_BED_ROOT}:nested`,
          from: "base",
        }),
      ),
    ).resolves.toMatchObject({
      steps: [
        {
          kind: "flow",
          transition: "goes-on",
          problem:
            "Step 1 runs /release, which runs another flow at its step 1; a sub-flow cannot run one.",
        },
      ],
    });
  });

  it("reads the working tree of a repo without origin/HEAD, and says so", async () => {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: null });
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "tidy", text: "steps:\n" }]);

    const detail = await bed.queries.execute(
      new GetFlowQuery({
        startRef: null,
        taskId: null,
        id: `project:${FLOW_BED_ROOT}:tidy`,
        from: "base",
      }),
    );

    expect(detail).toMatchObject({
      local: null,
      localChanges: null,
      source: { kind: "working-tree" },
    });
  });

  it.each([
    {
      why: "the remote has branches and none is known as its main one",
      repository: { originHead: null, remotes: { origin: ["trunk", "fix"] } },
      missing: true,
    },
    {
      why: "origin/HEAD names it",
      repository: {
        originHead: "origin/trunk",
        remotes: { origin: ["trunk"] },
      },
      missing: false,
    },
    {
      why: "the repo has no remote",
      repository: { originHead: null, current: "trunk" },
      missing: false,
    },
    {
      why: "only another remote than origin was fetched",
      repository: { originHead: null, remotes: { fork: ["trunk"] } },
      missing: false,
    },
  ])(
    "says that the base ref of a repo is missing: $missing, when $why",
    async ({ repository, missing }) => {
      bed.git.addRepository({ root: FLOW_BED_ROOT, ...repository });

      const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

      expect(
        groups.map(({ kind, baseRefMissing }) => ({ kind, baseRefMissing })),
      ).toEqual([{ kind: "project", baseRefMissing: missing }]);
    },
  );

  it("does not say the base ref is missing when git could not read it", async () => {
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/trunk",
      remotes: { origin: ["trunk"] },
    });
    vi.spyOn(bed.git, "baseRef").mockRejectedValue(new Error("git broke"));

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(groups).toMatchObject([{ kind: "project", baseRefMissing: false }]);
  });

  it.each([
    { why: "the commit the checkout is on", at: "head" },
    { why: "the commit its branch left the base ref at", at: "fork" },
  ])(
    "says a flow of the base ref was deleted here once $why had it, and runs it still",
    async ({ at }) => {
      const had = {
        root: FLOW_BED_ROOT,
        commit: FAKE_HEAD,
        tree: MERGED,
      };
      bed.git.forkAt(at === "head" ? had : { ...had, commit: "f".repeat(40) });

      const { flows } = await bed.queries.execute(
        new ListFlowsQuery({
          startRef: null,
          taskId: null,
          repoId: bed.repoId,
        }),
      );

      expect(flows).toMatchObject([
        { name: "ship", launchable: true, local: null, deletedLocally: true },
      ]);
      await expect(
        bed.queries.execute(
          new GetFlowQuery({
            startRef: null,
            taskId: null,
            id: `project:${FLOW_BED_ROOT}:ship`,
            from: "base",
          }),
        ),
      ).resolves.toMatchObject({ deletedLocally: true });
    },
  );

  it("does not say deleted of a flow the checkout is only behind on, nor of one it still has", async () => {
    bed.git.forkAt({ root: FLOW_BED_ROOT, commit: "f".repeat(40), tree: {} });
    await expect(
      bed.queries.execute(
        new ListFlowsQuery({
          startRef: null,
          taskId: null,
          repoId: bed.repoId,
        }),
      ),
    ).resolves.toMatchObject({
      flows: [{ name: "ship", deletedLocally: false }],
    });

    bed.git.forkAt({
      root: FLOW_BED_ROOT,
      commit: "f".repeat(40),
      tree: MERGED,
    });
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "ship", text: SHIP }]);
    await expect(
      bed.queries.execute(
        new ListFlowsQuery({
          startRef: null,
          taskId: null,
          repoId: bed.repoId,
        }),
      ),
    ).resolves.toMatchObject({
      flows: [{ name: "ship", deletedLocally: false }],
    });
  });

  it("says outdated of a flow the base ref dropped since the checkout left it, and not of one committed here only", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "ship", text: SHIP },
      { name: "old", text: SHIP },
      { name: "mine", text: SHIP },
    ]);
    bed.git.forkAt({
      root: FLOW_BED_ROOT,
      commit: "f".repeat(40),
      tree: { ...MERGED, ".verdikt/flows/old.yaml": SHIP },
    });

    await expect(offered()).resolves.toMatchObject([
      { name: "mine", local: { only: true, outdated: false } },
      { name: "old", launchable: true, local: { only: true, outdated: true } },
      { name: "ship", local: null },
    ]);
  });

  it("names a script step of the list by its file alone, and a flow step without its slash", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: {
        ...MERGED,
        ".verdikt/flows/release.yaml": `${BUILD}  - flow: ship\n`,
        "scripts/build.sh": "echo",
      },
    });

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(groups[0]?.flows[0]).toMatchObject({
      name: "release",
      chain: [
        { label: "build.sh", path: "scripts/build.sh" },
        { label: "ship", path: null },
      ],
    });
  });

  it("watches the base ref, and tells the watchers once a fetch moves it", async () => {
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchCatalog({ signal: stop.signal });
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toContain(
        `${FLOW_BED_ROOT}/.git/refs/remotes/origin`,
      );
    }, WAIT);

    bed.watcher.write(`${FLOW_BED_ROOT}/.git/refs/remotes/origin/main`);

    await expect(first).resolves.toEqual({ done: false, value: {} });
    stop.abort();
  });

  it("watches the scripts a project flow runs, so an edit of one alone shows as a local change", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: { ".verdikt/flows/build.yaml": BUILD, "scripts/build.sh": "one" },
    });
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchCatalog({ signal: stop.signal });
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toContain(`${FLOW_BED_ROOT}/scripts`);
    }, WAIT);

    bed.watcher.write(`${FLOW_BED_ROOT}/scripts/build.sh`);

    await expect(first).resolves.toEqual({ done: false, value: {} });
    stop.abort();
  });

  it("finds the base ref a fetch brings while the catalog is watched, without origin/HEAD", async () => {
    const noBase = { root: FLOW_BED_ROOT, originHead: null, current: "main" };
    bed.git.addRepository(noBase);
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchCatalog({ signal: stop.signal });
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toContain(
        `${FLOW_BED_ROOT}/.git/refs/remotes/origin`,
      );
    }, WAIT);

    bed.git.addRepository({ ...noBase, remotes: { origin: ["fix", "main"] } });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: MERGED,
    });
    bed.watcher.write(`${FLOW_BED_ROOT}/.git/refs/remotes/origin/main`);

    await expect(first).resolves.toEqual({ done: false, value: {} });
    await expect(offered()).resolves.toEqual([
      { name: "ship", launchable: true, local: null },
    ]);
    stop.abort();
  });
});

describe("fetching the base ref of a repo", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      current: "feat/ship",
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("fetches origin of every repo as the host starts, and offers what the fetch brought", async () => {
    const repos = bed.module.get(RepoService);
    bed.git.pushToOrigin({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: MERGED,
    });

    await repos.onApplicationBootstrap();

    await vi.waitFor(() => {
      expect(bed.git.fetchesOf(FLOW_BED_ROOT)).toBe(1);
    }, WAIT);
    await vi.waitFor(async () => {
      const { flows } = await bed.queries.execute(
        new ListFlowsQuery({
          startRef: null,
          taskId: null,
          repoId: bed.repoId,
        }),
      );
      expect(flows.map((flow) => flow.name)).toEqual(["ship"]);
    }, WAIT);
  });

  it("fetches origin of a repo at most once every five minutes", async () => {
    const repos = bed.module.get(RepoService);
    const repo = await repos.get(bed.repoId);

    repos.fetchBase(repo);
    repos.fetchBase(repo);
    await vi.waitFor(() => {
      expect(bed.git.fetchesOf(FLOW_BED_ROOT)).toBe(1);
    }, WAIT);

    bed.clock.advance(5 * 60 * 1000);
    repos.fetchBase(repo);
    await vi.waitFor(() => {
      expect(bed.git.fetchesOf(FLOW_BED_ROOT)).toBe(2);
    }, WAIT);
  });
});
