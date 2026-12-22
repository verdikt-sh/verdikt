import { GitService } from "@repo/core/modules/git/git.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";
import {
  CAREFUL,
  VARIANT_TASK_ID as TASK_ID,
  variantDirOf,
} from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const STAYED = {
  level: "warn",
  message: "the run refs of a removed worktree stayed",
};

describe("VariantService", () => {
  let bed: FlowBed;
  let variants: VariantService;

  beforeEach(async () => {
    bed = await bootFlows();
    variants = bed.module.get(VariantService);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("warns that the run refs stayed when git cannot drop them", async () => {
    await variants.dropTaskRefs({ root: "/code/gone", taskId: TASK_ID });

    expect(bed.logger.entries).toContainEqual(expect.objectContaining(STAYED));
  });

  it("warns that the run refs stayed, and throws nothing, when git fails while dropping them", async () => {
    vi.spyOn(bed.module.get(GitService), "deleteRefs").mockRejectedValue(
      new Error("git is missing"),
    );

    await variants.dropTaskRefs({ root: "/code/platform", taskId: TASK_ID });

    expect(bed.logger.entries).toContainEqual(expect.objectContaining(STAYED));
  });

  it("drops the run refs of a task without a warning", async () => {
    await variants.dropTaskRefs({ root: "/code/platform", taskId: TASK_ID });

    expect(bed.logger.entries).not.toContainEqual(
      expect.objectContaining(STAYED),
    );
  });

  it("gives the artifacts folder of a variant inside the worktree", () => {
    expect(
      variants.artifactsFolderOf({
        worktree: "/code/platform-wt",
        taskId: TASK_ID,
        place: CAREFUL,
      }),
    ).toBe(`/code/platform-wt/${variantDirOf(CAREFUL)}`);
  });
});
