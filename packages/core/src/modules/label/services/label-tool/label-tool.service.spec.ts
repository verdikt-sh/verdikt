import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { LabelToolService } from "@repo/core/modules/label/services/label-tool/label-tool.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import { hideLabel, labelTask } from "@repo/core/test-utils/label-testing";
import {
  bootTaskCreation,
  createTaskInRepo,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";

describe("LabelToolService", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation({ imports: [CoreLabelModule] });
    await createTaskInRepo(bed, {
      taskId: TASK,
      root: "/code/widget",
      originUrl: "git@github.com:acme/widget.git",
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("tells the tools the labels a task shows now", async () => {
    const told = vi.spyOn(
      bed.module.get(ToolService, { strict: false }),
      "tellLabelsWith",
    );
    bed.module.get(LabelToolService, { strict: false }).onModuleInit();
    const labelsOf = told.mock.calls[0]?.[0];
    const before = await labelsOf?.(TASK);

    await labelTask(bed, {
      taskId: TASK,
      texts: ["client=t-leclerc", "urgent"],
    });
    const labelled = await labelsOf?.(TASK);
    await hideLabel(bed, "urgent");

    expect(before).toEqual([]);
    expect(labelled).toEqual([
      { key: "client", value: "t-leclerc" },
      { key: "urgent", value: null },
    ]);
    expect(await labelsOf?.(TASK)).toEqual([
      { key: "client", value: "t-leclerc" },
    ]);
  });
});
