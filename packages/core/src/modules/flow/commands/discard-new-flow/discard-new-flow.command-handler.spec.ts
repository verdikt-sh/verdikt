import { CreateFlowFileCommand } from "@repo/core/modules/flow/commands/create-flow-file/create-flow-file.command";
import { DiscardNewFlowCommand } from "@repo/core/modules/flow/commands/discard-new-flow/discard-new-flow.command";
import {
  FlowLocalNotDiscardedException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { GetNewFlowQuery } from "@repo/core/modules/flow/queries/get-new-flow/get-new-flow.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VERDIKT_HOME = `${FAKE_HOME}/.verdikt`;
const PERSONAL_FLOWS = `${VERDIKT_HOME}/flows`;
const PROJECT_FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";

describe("DiscardNewFlowCommand", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function create(level: "project" | "personal", name: string) {
    return bed.commands.execute(
      new CreateFlowFileCommand({ repoId: bed.repoId, level, name }),
    );
  }

  async function discard(id: string) {
    const files = (await newFlow(id))?.files ?? [];
    return bed.commands.execute(new DiscardNewFlowCommand({ id, files }));
  }

  function newFlow(id: string) {
    return bed.queries.execute(new GetNewFlowQuery({ id }));
  }

  it("deletes a new personal flow and the scripts only it runs, keeps a script another flow runs, and forgets it", async () => {
    await create("personal", "triage");
    bed.flowDisk.put(PERSONAL_FLOWS, [
      {
        name: "triage",
        text: "steps:\n  - run: ./scripts/check.sh\n  - run: ./scripts/shared.sh\n",
      },
      { name: "solo", text: "steps:\n  - run: ./scripts/shared.sh\n" },
    ]);
    bed.flowDisk.putScripts(VERDIKT_HOME, {
      "scripts/check.sh": "echo check\n",
      "scripts/shared.sh": "echo shared\n",
    });

    await expect(discard("personal::triage")).resolves.toEqual({
      restored: 0,
      deleted: 2,
      kept: 0,
    });

    await expect(bed.flowDisk.files(PERSONAL_FLOWS)).resolves.toEqual([
      expect.objectContaining({ name: "solo" }),
    ]);
    await expect(
      bed.flowDisk.scriptAt({ place: VERDIKT_HOME, path: "scripts/check.sh" }),
    ).resolves.toEqual({ kind: "missing" });
    await expect(
      bed.flowDisk.scriptAt({ place: VERDIKT_HOME, path: "scripts/shared.sh" }),
    ).resolves.toEqual({ kind: "file" });
    await expect(newFlow("personal::triage")).resolves.toBeNull();
  });

  it("deletes a new project flow from the working tree of the repo", async () => {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({ root: FLOW_BED_ROOT, commit: BASE_COMMIT, tree: {} });
    const { id } = await create("project", "release");

    await expect(discard(id)).resolves.toEqual({
      restored: 0,
      deleted: 1,
      kept: 0,
    });

    await expect(bed.flowDisk.files(PROJECT_FLOWS)).resolves.toEqual([]);
    await expect(newFlow(id)).resolves.toBeNull();
  });

  it("leaves the skills a new project flow calls as they are, new or changed", async () => {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: { ".claude/skills/review/SKILL.md": "Review.\n" },
    });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "review", text: "Review twice.\n" },
      { folder: "polish", text: "Polish.\n" },
    ]);
    const { id } = await create("project", "release");
    bed.flowDisk.put(PROJECT_FLOWS, [
      {
        name: "release",
        text: "steps:\n  - skill: review\n  - skill: polish\n",
      },
    ]);

    await expect(discard(id)).resolves.toEqual({
      restored: 0,
      deleted: 1,
      kept: 0,
    });

    expect(bed.git.restored).toEqual([]);
  });

  it("lists the exact files it deletes, and leaves one written since", async () => {
    await create("personal", "triage");
    const text = "steps:\n  - run: ./scripts/check.sh\n";
    bed.flowDisk.put(PERSONAL_FLOWS, [{ name: "triage", text }]);
    const files = (await newFlow("personal::triage"))?.files ?? [];
    expect(files).toMatchObject([{ path: "flows/triage.yaml", change: "new" }]);
    bed.flowDisk.putScripts(VERDIKT_HOME, { "scripts/check.sh": "echo\n" });

    await expect(
      bed.commands.execute(
        new DiscardNewFlowCommand({ id: "personal::triage", files }),
      ),
    ).resolves.toEqual({ restored: 0, deleted: 1, kept: 0 });

    await expect(
      bed.flowDisk.scriptAt({ place: VERDIKT_HOME, path: "scripts/check.sh" }),
    ).resolves.toEqual({ kind: "file" });
  });

  it("keeps the script of a new project flow another flow runs too", async () => {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({ root: FLOW_BED_ROOT, commit: BASE_COMMIT, tree: {} });
    const { id } = await create("project", "release");
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "release", text: "steps:\n  - run: ./scripts/shared.sh\n" },
      { name: "other", text: "steps:\n  - run: ./scripts/shared.sh\n" },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/shared.sh": "echo\n" });

    await expect(discard(id)).resolves.toEqual({
      restored: 0,
      deleted: 1,
      kept: 0,
    });

    await expect(
      bed.flowDisk.scriptAt({
        place: FLOW_BED_ROOT,
        path: "scripts/shared.sh",
      }),
    ).resolves.toEqual({ kind: "file" });
  });

  it("puts back a new flow the base ref has got since, and never deletes it", async () => {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({ root: FLOW_BED_ROOT, commit: BASE_COMMIT, tree: {} });
    const { id } = await create("project", "release");
    const path = ".verdikt/flows/release.yaml";
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: "f".repeat(40),
      tree: { [path]: "steps:\n  - ask: Ready?\n" },
    });
    bed.flowDisk.put(PROJECT_FLOWS, [
      { name: "release", text: "steps:\n  - ask: Go?\n" },
    ]);

    expect((await newFlow(id))?.files).toMatchObject([
      { path, change: "changed" },
    ]);
    await expect(discard(id)).resolves.toEqual({
      restored: 1,
      deleted: 0,
      kept: 0,
    });
    await expect(bed.flowDisk.files(PROJECT_FLOWS)).resolves.toHaveLength(1);
  });

  it("keeps the scripts of a new flow while another flow cannot be read", async () => {
    await create("personal", "triage");
    bed.flowDisk.put(PERSONAL_FLOWS, [
      { name: "triage", text: "steps:\n  - run: ./scripts/deploy.sh\n" },
      { name: "solo", text: "steps:\n  - run: [\n" },
    ]);
    bed.flowDisk.putScripts(VERDIKT_HOME, { "scripts/deploy.sh": "echo\n" });

    expect((await newFlow("personal::triage"))?.files).toMatchObject([
      { path: "flows/triage.yaml", change: "new" },
    ]);
  });

  it("touches nothing and keeps the flow new when its file was rewritten since the list", async () => {
    await create("personal", "triage");
    const text = "steps:\n  - run: ./scripts/check.sh\n";
    bed.flowDisk.put(PERSONAL_FLOWS, [{ name: "triage", text }]);
    bed.flowDisk.putScripts(VERDIKT_HOME, { "scripts/check.sh": "echo\n" });
    const files = (await newFlow("personal::triage"))?.files ?? [];
    expect(files).toHaveLength(2);
    bed.flowDisk.put(PERSONAL_FLOWS, [
      { name: "triage", text: `${text}  - ask: Go?\n` },
    ]);

    await expect(
      bed.commands.execute(
        new DiscardNewFlowCommand({ id: "personal::triage", files }),
      ),
    ).rejects.toThrow(FlowLocalNotDiscardedException);

    await expect(
      bed.flowDisk.scriptAt({ place: VERDIKT_HOME, path: "scripts/check.sh" }),
    ).resolves.toEqual({ kind: "file" });
    await expect(discard("personal::triage")).resolves.toMatchObject({
      deleted: 2,
    });
  });

  it("keeps the flow new while git cannot read the base ref", async () => {
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({ root: FLOW_BED_ROOT, commit: BASE_COMMIT, tree: {} });
    const { id } = await create("project", "release");
    const listed = (await newFlow(id))?.files ?? [];
    const read = vi.spyOn(bed.git, "treeFiles").mockResolvedValue(null);

    for (const files of [listed, []]) {
      await expect(
        bed.commands.execute(new DiscardNewFlowCommand({ id, files })),
      ).rejects.toThrow(FlowLocalNotDiscardedException);
    }

    read.mockRestore();
    await expect(bed.flowDisk.files(PROJECT_FLOWS)).resolves.toHaveLength(1);
    await expect(discard(id)).resolves.toMatchObject({ deleted: 1 });
  });

  it("refuses a flow that is not new, and keeps its file", async () => {
    bed.flowDisk.put(PERSONAL_FLOWS, [
      { name: "solo", text: "steps:\n  - skill: research\n" },
    ]);

    await expect(discard("personal::solo")).rejects.toThrow(
      FlowNotFoundException,
    );
    await expect(bed.flowDisk.files(PERSONAL_FLOWS)).resolves.toHaveLength(1);
  });
});
