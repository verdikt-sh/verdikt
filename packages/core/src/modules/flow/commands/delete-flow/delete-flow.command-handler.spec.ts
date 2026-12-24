import { EventBus, ofType } from "@nestjs/cqrs";
import { DeleteFlowCommand } from "@repo/core/modules/flow/commands/delete-flow/delete-flow.command";
import { FlowDeletedEvent } from "@repo/core/modules/flow/domain/flow/flow-deleted.event";
import {
  FlowNotDeletedException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
  writeNewFlow,
} from "@repo/core/test-utils/flow-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BASE_COMMIT = "abc1234def5678abc1234def5678abc1234def56";
const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const PERSONAL = `${FAKE_HOME}/.verdikt/flows`;
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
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
    return bed.commands.execute(new DeleteFlowCommand({ id }));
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
    return (await bed.queries.execute(new GetFlowQuery({ id })))?.deletable;
  }

  it("deletes the file of a flow no commit holds, with the scripts only it runs", async () => {
    await expect(deletable(SHIP)).resolves.toBe(true);

    await deleted(SHIP);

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
      bed.queries.execute(new GetFlowQuery({ id: task.flowId })),
    ).resolves.toMatchObject({ deletable: true, isNew: true });
    await deleted(task.flowId);
    following.unsubscribe();

    await expect(names(PERSONAL)).resolves.toEqual([]);
    expect(events).toEqual([new FlowDeletedEvent(task.flowId, [TASK_ID])]);
  });

  it("answers that a flow is gone", async () => {
    await expect(deleted("personal::nothing")).rejects.toBeInstanceOf(
      FlowNotFoundException,
    );
  });
});
