import {
  type AutomationBed,
  bootAutomations,
  createAutomation,
  runAutomation,
  trustScripts,
} from "@repo/core/test-utils/automation-testing";
import { queriesMade } from "@repo/core/test-utils/query-count";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("AutomationViewService", () => {
  let bed: AutomationBed;

  beforeEach(async () => {
    bed = await bootAutomations();
    await trustScripts(bed);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function addOneWithRuns(name: string): Promise<void> {
    const { id } = await createAutomation(bed, { name });
    await runAutomation(bed, id);
    bed.clock.advance(1000);
    await runAutomation(bed, id);
  }

  it("reads the list with as many queries for many automations as for one", async () => {
    await addOneWithRuns("first");
    const one = await queriesMade(() => bed.automations.list(null));
    for (let index = 0; index < 8; index += 1) {
      await addOneWithRuns(`automation ${index}`);
    }

    const many = await queriesMade(async () => {
      const listed = await bed.automations.list(null);
      expect(listed).toHaveLength(9);
      expect(listed.every(({ runs }) => runs.length === 1)).toBe(true);
      expect(listed.every(({ lastRun }) => lastRun?.status === "skipped")).toBe(
        true,
      );
    });

    expect(one.length).toBeGreaterThan(0);
    expect(many).toHaveLength(one.length);
  });
});
