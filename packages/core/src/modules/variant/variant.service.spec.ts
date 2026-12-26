import { VariantService } from "@repo/core/modules/variant/variant.service";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";
import {
  CAREFUL,
  VARIANT_TASK_ID as TASK_ID,
  variantDirOf,
} from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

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
