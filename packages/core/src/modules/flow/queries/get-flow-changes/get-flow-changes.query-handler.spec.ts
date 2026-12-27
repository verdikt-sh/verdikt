import { GetFlowChangesQuery } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.query";
import {
  bootFlows,
  changeFlow,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const ID = `project:${FLOW_BED_ROOT}:ship`;
const AT_BASE = [
  "version: 2",
  "steps:",
  "  - id: build",
  "    run: ./scripts/build.sh",
  "  - id: ship",
  "    run: ./scripts/ship.sh",
  "",
].join("\n");
const WITH_TEST = [
  "version: 2",
  "steps:",
  "  - id: test",
  "    run: ./scripts/test.sh",
  "  - id: build",
  "    run: ./scripts/build.sh --fast",
  "  - id: ship",
  "    run: ./scripts/ship.sh",
  "",
].join("\n");
const WITHOUT_SHIP = [
  "version: 2",
  "steps:",
  "  - id: test",
  "    run: ./scripts/test.sh",
  "  - id: build",
  "    run: ./scripts/build.sh --fast",
  "    on_fail: { goto: test, max: 2 }",
  "",
].join("\n");

function stepsOf(
  comparison: { steps: { id: string; change: string }[] } | null,
) {
  return comparison?.steps.map(({ id, change }) => ({ id, change }));
}

describe("GetFlowChangesQuery", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({
      root: FLOW_BED_ROOT,
      originHead: "origin/main",
      current: "ada/tidy",
    });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: { ".verdikt/flows/ship.yaml": AT_BASE },
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function changesOf(id: string, taskId: string | null = null) {
    return bed.queries.execute(new GetFlowChangesQuery({ id, taskId }));
  }

  function working(text: string) {
    bed.flowDisk.put(FLOWS, [{ name: "ship", text }]);
  }

  it("compares the working-tree file with the base ref step by step, each changed step with the diff of its own lines", async () => {
    working(WITH_TEST);

    const changes = await changesOf(ID);

    expect(changes?.sinceRequest).toBeNull();
    expect(stepsOf(changes?.base ?? null)).toEqual([
      { id: "test", change: "added" },
      { id: "build", change: "changed" },
      { id: "ship", change: "same" },
    ]);
    expect(changes?.base?.count).toEqual({
      added: 1,
      changed: 1,
      removed: 0,
      linksChanged: 0,
    });
    const build = changes?.base?.steps.find((step) => step.id === "build");
    expect(build?.diff).toMatchObject({ added: 1, removed: 1 });
    expect(build?.diff.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          change: "removed",
          text: "    run: ./scripts/build.sh",
        }),
        expect.objectContaining({
          change: "added",
          text: "    run: ./scripts/build.sh --fast",
        }),
      ]),
    );
  });

  it("keeps the file as it was when a conversation asked for its change, and compares the working tree with it", async () => {
    working(WITH_TEST);
    await changeFlow(bed, {
      id: TASK_ID,
      flowId: ID,
      request: "Drop the ship step",
      session: firstSessionOf(TASK_ID),
    });
    working(WITHOUT_SHIP);

    const changes = await changesOf(ID, TASK_ID);

    expect(stepsOf(changes?.sinceRequest ?? null)).toEqual([
      { id: "test", change: "same" },
      { id: "build", change: "same" },
      { id: "ship", change: "removed" },
    ]);
    const build = changes?.sinceRequest?.steps.find(
      (step) => step.id === "build",
    );
    expect(build?.linkChanged).toBe(true);
    expect(changes?.sinceRequest?.count).toEqual({
      added: 0,
      changed: 0,
      removed: 1,
      linksChanged: 1,
    });
    expect(stepsOf(changes?.base ?? null)).toEqual([
      { id: "test", change: "added" },
      { id: "build", change: "changed" },
      { id: "ship", change: "removed" },
    ]);
  });

  it.each([
    { base: "", now: "trust-tools: true\n", change: "added" },
    { base: "trust-tools: true\n", now: "", change: "removed" },
    { base: "trust-tools: false\n", now: "", change: null },
  ])(
    "says that a flow whose steps did not change $change the trust of its tools",
    async ({ base, now, change }) => {
      bed.git.commitBase({
        root: FLOW_BED_ROOT,
        commit: BASE_COMMIT,
        tree: { ".verdikt/flows/ship.yaml": base + AT_BASE },
      });
      working(now + AT_BASE);

      const changes = await changesOf(ID);

      expect(changes?.base).toMatchObject({
        trustTools: change,
        count: { added: 0, changed: 0, removed: 0, linksChanged: 0 },
      });
    },
  );

  it("compares with an empty flow when the base ref has no such file", async () => {
    bed.git.commitBase({ root: FLOW_BED_ROOT, commit: BASE_COMMIT, tree: {} });
    working(AT_BASE);

    const changes = await changesOf(ID);

    expect(stepsOf(changes?.base ?? null)).toEqual([
      { id: "build", change: "added" },
      { id: "ship", change: "added" },
    ]);
  });

  it("has no comparison with a version of the file that does not read", async () => {
    working("steps: [\n");

    const changes = await changesOf(ID);

    expect(changes).toEqual({
      baseRef: "origin/main",
      base: null,
      sinceRequest: null,
    });
  });

  it("answers nothing for a flow no repo holds", async () => {
    await expect(changesOf("personal::ship")).resolves.toBeNull();
  });
});
