import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  bootFlows,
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

const MERGED: FakeTree = {
  ".verdikt/flows/ship.yaml": SHIP,
  ".claude/skills/review": { link: "../../.agents/skills/review" },
  ".agents/skills/review/SKILL.md": "---\ndescription: Reviews\n---\n",
};

describe("the project flows of a repo read at its base ref", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: MERGED,
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function offered() {
    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ repoId: bed.repoId }),
    );
    return flows.map(({ name, launchable, draft }) => ({
      name,
      launchable,
      draft,
    }));
  }

  it("offers a flow merged on the base ref, and checks its steps against the base ref's skills, while the clone sits on a branch without either", async () => {
    await expect(offered()).resolves.toEqual([
      { name: "ship", launchable: true, draft: false },
    ]);
  });

  it("says which ref and commit a flow was read from", async () => {
    const detail = await bed.queries.execute(
      new GetFlowQuery({ id: `project:${FLOW_BED_ROOT}:ship` }),
    );

    expect(detail).toMatchObject({
      draft: false,
      source: { kind: "base", ref: "origin/main", commit: BASE_COMMIT },
      steps: [{ skill: "review", description: "Reviews", problem: null }],
    });
  });

  it("shows a flow of the working tree the base ref lacks as a local draft that still starts, checked against the skills of both", async () => {
    bed.skillDisk.put(PROJECT_SKILLS, [{ folder: "polish", text: "" }]);
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "ship", text: SHIP },
      { name: "tidy", text: "steps:\n  - skill: polish\n  - skill: review\n" },
    ]);

    await expect(offered()).resolves.toEqual([
      { name: "ship", launchable: true, draft: false },
      { name: "tidy", launchable: true, draft: true },
    ]);
    await expect(
      bed.queries.execute(
        new GetFlowQuery({ id: `project:${FLOW_BED_ROOT}:tidy` }),
      ),
    ).resolves.toMatchObject({
      draft: true,
      editUrl: null,
      source: { kind: "working-tree" },
    });
  });

  it("shows a flow edited in the working tree as a local draft, read from the working tree", async () => {
    bed.flowDisk.put(PROJECT_FLOWS, [
      {
        name: "ship",
        text: "description: Edited\nsteps:\n  - skill: review\n",
      },
    ]);

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(groups.flatMap((group) => group.flows)).toMatchObject([
      { name: "ship", description: "Edited", draft: true },
    ]);
  });

  it("checks a flow merged on the base ref against the base ref's skills only, not the working tree's", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: { ".verdikt/flows/ship.yaml": SHIP },
    });
    bed.skillDisk.put(PROJECT_SKILLS, [{ folder: "review", text: "" }]);

    await expect(offered()).resolves.toEqual([
      { name: "ship", launchable: false, draft: false },
    ]);
  });

  it("reads the working tree of a repo without origin/HEAD, and says so", async () => {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: null });
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "tidy", text: "steps:\n" }]);

    const detail = await bed.queries.execute(
      new GetFlowQuery({ id: `project:${FLOW_BED_ROOT}:tidy` }),
    );

    expect(detail).toMatchObject({
      draft: false,
      source: { kind: "working-tree" },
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
});

describe("fetching the base ref of a repo", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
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
        new ListFlowsQuery({ repoId: bed.repoId }),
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
