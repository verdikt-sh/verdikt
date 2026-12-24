import { STEP_KEYS } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-step.schema";
import {
  INPUT_KEYS,
  OUTPUT_KEYS,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import { FLOW_KEYS } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.schema";
import { FLOW_FORMAT } from "@repo/core/modules/flow/domain/flow/flow-format.catalog";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import {
  bootFlows,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const EXAMPLES = [...FLOW_FORMAT.matchAll(/```yaml\n([\s\S]*?)```/gu)].map(
  ([, text = ""], index) => ({ name: `example-${String(index + 1)}`, text }),
);

describe("the flow format given to Claude", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.skillDisk.put(
      `${FLOW_BED_ROOT}/.claude/skills`,
      ["implement", "compare", "code-review", "open-pr"].map((folder) => ({
        folder,
        text: "",
      })),
    );
    bed.flowDisk.putScripts(FLOW_BED_ROOT, {
      "scripts/test.sh": "#!/bin/sh\n",
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it.each([
    ["flow", FLOW_KEYS],
    ["input", INPUT_KEYS],
    ["output", OUTPUT_KEYS],
    ["step", STEP_KEYS],
  ])("names every key of a %s", (_kind, keys) => {
    expect(keys.filter((key) => !FLOW_FORMAT.includes(`${key}:`))).toEqual([]);
  });

  it("gives whole examples that pass the check, one of them an A/B with a judge", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, EXAMPLES);

    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    const flows = groups.flatMap(({ flows: listed }) => listed);
    expect(flows.map(({ name, problem }) => ({ name, problem }))).toEqual(
      EXAMPLES.map(({ name }) => ({ name, problem: null })),
    );
    expect(EXAMPLES.some(({ text }) => text.includes("suggest: ${{"))).toBe(
      true,
    );
  });
});
