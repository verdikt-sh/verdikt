import { EventBus, ofType } from "@nestjs/cqrs";
import { DeleteFlowCommand } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.command";
import { FlowDeletedEvent } from "@repo/core/modules/flow/domain/flow/flow-deleted.event";
import {
  FlowFileNotDeletedException,
  FlowNotDeletedException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { ListedLocalFile } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { GetFlowDeletionQuery } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.query";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  deleteFlow,
  type FlowBed,
  writeNewFlow,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const PERSONAL = `${FAKE_HOME}/.verdikt/flows`;
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const HOME = `${FAKE_HOME}/.verdikt`;
const TRIAGE = "personal::triage";
const SHIP = `project:${FLOW_BED_ROOT}:ship`;

describe("DeleteFlowCommand", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.git.addRepository({ root: FLOW_BED_ROOT, originHead: "origin/main" });
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: {
        ".verdikt/flows/shared.yaml": "steps:\n  - run: ./scripts/lint.sh\n",
        "scripts/lint.sh": "lint\n",
      },
    });
    bed.flowDisk.put(FLOWS, [
      { name: "shared", text: "steps:\n  - run: ./scripts/lint.sh\n" },
      {
        name: "ship",
        text: [
          "steps:",
          "  - run: ./scripts/only.sh",
          "  - run: ./scripts/both.sh",
          "  - run: ./scripts/lint.sh",
          "",
        ].join("\n"),
      },
      { name: "other", text: "steps:\n  - run: ./scripts/both.sh\n" },
    ]);
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/only.sh": "only\n",
      "scripts/both.sh": "both\n",
      "scripts/lint.sh": "lint\n",
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function deleted(id: string) {
    return deleteFlow(bed, id);
  }

  function listed(id: string): Promise<ListedLocalFile[] | null> {
    return bed.queries.execute(new GetFlowDeletionQuery({ id }));
  }

  async function script(place: string, path: string): Promise<string> {
    return (await bed.flowDisk.scriptAt({ place, path })).kind;
  }

  async function names(folder: string): Promise<string[]> {
    return (await bed.flowDisk.files(folder)).map(({ name }) => name);
  }

  async function scriptsLeft(): Promise<string[]> {
    const paths = ["scripts/only.sh", "scripts/both.sh", "scripts/lint.sh"];
    const found = await Promise.all(
      paths.map((path) =>
        bed.flowDisk.scriptAt({ place: FLOW_BED_ROOT, path }),
      ),
    );
    return paths.filter((_path, index) => found[index]?.kind === "file");
  }

  async function deletable(id: string): Promise<boolean | undefined> {
    return (
      await bed.queries.execute(
        new GetFlowQuery({ startRef: null, taskId: null, id, from: "base" }),
      )
    )?.deletable;
  }

  it("deletes the file of a flow no commit holds, with the scripts only it runs", async () => {
    await expect(deletable(SHIP)).resolves.toBe(true);
    await expect(listed(SHIP)).resolves.toEqual([
      {
        path: ".verdikt/flows/ship.yaml",
        change: "new",
        digest: expect.any(String),
      },
      { path: "scripts/only.sh", change: "new", digest: expect.any(String) },
    ]);

    await expect(deleted(SHIP)).resolves.toEqual({
      restored: 0,
      deleted: 2,
      kept: 0,
    });

    await expect(names(FLOWS)).resolves.toEqual(["shared", "other"]);
    await expect(scriptsLeft()).resolves.toEqual([
      "scripts/both.sh",
      "scripts/lint.sh",
    ]);
  });

  it("finds the scripts of a flow whose file is broken", async () => {
    bed.flowDisk.put(FLOWS, [
      {
        name: "ship",
        text: "stpes:\n  - run: ./scripts/only.sh # the build\n",
      },
    ]);

    await deleted(SHIP);

    await expect(names(FLOWS)).resolves.toEqual([]);
    await expect(scriptsLeft()).resolves.toEqual([
      "scripts/both.sh",
      "scripts/lint.sh",
    ]);
  });

  it("refuses a flow of the base, or one committed on the branch of the checkout", async () => {
    const shared = `project:${FLOW_BED_ROOT}:shared`;
    await expect(deletable(shared)).resolves.toBe(false);
    await expect(deleted(shared)).rejects.toBeInstanceOf(
      FlowNotDeletedException,
    );

    bed.git.commitHead({
      root: FLOW_BED_ROOT,
      tree: { ".verdikt/flows/ship.yaml": "steps: []\n" },
    });

    await expect(deletable(SHIP)).resolves.toBe(false);
    await expect(listed(SHIP)).resolves.toBeNull();
    await expect(deleted(SHIP)).rejects.toBeInstanceOf(FlowNotDeletedException);
    await expect(names(FLOWS)).resolves.toContain("ship");
  });

  it("refuses a flow while git cannot say what is committed", async () => {
    vi.spyOn(bed.git, "treeFiles").mockResolvedValue(null);

    await expect(deletable(SHIP)).resolves.toBe(false);
    await expect(deleted(SHIP)).rejects.toBeInstanceOf(FlowNotDeletedException);
    await expect(names(FLOWS)).resolves.toContain("ship");
  });

  it("always deletes a personal flow, and says which conversation wrote it", async () => {
    const task = await writeNewFlow(bed, {
      id: TASK_ID,
      repoId: null,
      level: "personal",
      name: "triage",
      from: null,
      request: "Sort the issues",
      session: firstSessionOf(TASK_ID),
    });
    bed.flowDisk.put(PERSONAL, [
      { name: "triage", text: "steps:\n  - run: ./scripts/sort.sh\n" },
    ]);
    const events: FlowDeletedEvent[] = [];
    const following = bed.module
      .get(EventBus)
      .pipe(ofType(FlowDeletedEvent))
      .subscribe((event) => events.push(event));

    await expect(
      bed.queries.execute(
        new GetFlowQuery({
          startRef: null,
          taskId: null,
          id: task.flowId,
          from: "base",
        }),
      ),
    ).resolves.toMatchObject({ deletable: true });
    await deleted(task.flowId);
    following.unsubscribe();

    await expect(names(PERSONAL)).resolves.toEqual([]);
    expect(events).toEqual([new FlowDeletedEvent(task.flowId, [TASK_ID])]);
  });

  it("deletes only the files it listed, and leaves a script written since", async () => {
    bed.flowDisk.put(PERSONAL, [
      { name: "triage", text: "steps:\n  - run: ./scripts/sort.sh\n" },
    ]);
    const files = (await listed(TRIAGE)) ?? [];
    expect(files).toMatchObject([{ path: "flows/triage.yaml", change: "new" }]);
    bed.flowDisk.putScripts(HOME, { "scripts/sort.sh": "sort\n" });

    await expect(
      bed.commands.execute(new DeleteFlowCommand({ id: TRIAGE, files })),
    ).resolves.toEqual({ restored: 0, deleted: 1, kept: 0 });

    await expect(names(PERSONAL)).resolves.toEqual([]);
    await expect(script(HOME, "scripts/sort.sh")).resolves.toBe("file");
  });

  it("leaves a script rewritten since the list, and says so", async () => {
    const files = (await listed(SHIP)) ?? [];
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/only.sh": "mine\n" });

    await expect(
      bed.commands.execute(new DeleteFlowCommand({ id: SHIP, files })),
    ).resolves.toEqual({ restored: 0, deleted: 1, kept: 1 });

    await expect(names(FLOWS)).resolves.toEqual(["shared", "other"]);
    await expect(scriptsLeft()).resolves.toContain("scripts/only.sh");
  });

  it("touches nothing when the flow was rewritten since the list, or when nothing was listed", async () => {
    const files = (await listed(SHIP)) ?? [];
    bed.flowDisk.put(FLOWS, [
      {
        name: "ship",
        text: "steps:\n  - run: ./scripts/only.sh\n  - ask: Go?\n",
      },
    ]);

    for (const asked of [files, []]) {
      await expect(
        bed.commands.execute(new DeleteFlowCommand({ id: SHIP, files: asked })),
      ).rejects.toBeInstanceOf(FlowFileNotDeletedException);
    }

    await expect(names(FLOWS)).resolves.toEqual(["ship"]);
    await expect(scriptsLeft()).resolves.toContain("scripts/only.sh");
  });

  it("keeps every script while another flow of the folder cannot be read", async () => {
    bed.flowDisk.put(PERSONAL, [
      { name: "triage", text: "steps:\n  - run: ./scripts/sort.sh\n" },
      { name: "solo", text: "steps:\n  - run: [\n" },
    ]);
    bed.flowDisk.putScripts(HOME, { "scripts/sort.sh": "sort\n" });

    await expect(listed(TRIAGE)).resolves.toMatchObject([
      { path: "flows/triage.yaml", change: "new" },
    ]);
  });

  it("keeps a script git ignores", async () => {
    vi.spyOn(bed.git, "ignoredPaths").mockResolvedValue(
      new Set(["scripts/only.sh"]),
    );

    await expect(listed(SHIP)).resolves.toMatchObject([
      { path: ".verdikt/flows/ship.yaml" },
    ]);
  });

  it("leaves the skills it calls as they are, new or changed", async () => {
    bed.git.commitBase({
      root: FLOW_BED_ROOT,
      commit: BASE_COMMIT,
      tree: { ".claude/skills/review/SKILL.md": "Review.\n" },
    });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "review", text: "Review twice.\n" },
      { folder: "polish", text: "Polish.\n" },
    ]);
    bed.flowDisk.put(FLOWS, [
      {
        name: "ship",
        text: "steps:\n  - skill: review\n  - skill: polish\n",
      },
    ]);

    await expect(deleted(SHIP)).resolves.toEqual({
      restored: 0,
      deleted: 1,
      kept: 0,
    });
    expect(bed.git.restored).toEqual([]);
  });

  it("answers that a flow is gone", async () => {
    await expect(deleted("personal::nothing")).rejects.toBeInstanceOf(
      FlowNotFoundException,
    );
  });
});
