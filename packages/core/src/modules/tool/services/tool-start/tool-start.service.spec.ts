import { RepoService } from "@repo/core/modules/repo/repo.service";
import type { OfferedTool } from "@repo/core/modules/tool/tool.service";
import {
  bootTools,
  PROJECT_TOOLS,
  TOOL_BED_ROOT,
  type ToolBed,
  trustedTextReads,
} from "@repo/core/test-utils/tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOOLS = 12;

describe("the tools a launch asks about", () => {
  let bed: ToolBed;

  beforeEach(async () => {
    bed = await bootTools();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function offered(count = TOOLS): Promise<OfferedTool[]> {
    for (let at = 0; at < count; at += 1) {
      const path = `${PROJECT_TOOLS}/tool-${String(at)}.py`;
      bed.toolDisk.put(path, `print(${String(at)})\n`);
    }
    return bed.tools.projectAt({ root: TOOL_BED_ROOT, commit: null });
  }

  async function trust(tools: readonly OfferedTool[]): Promise<void> {
    await bed.tools.trustShown({ root: TOOL_BED_ROOT, tools }, tools);
  }

  it("reads no trusted text when every tool is trusted", async () => {
    const tools = await offered();
    await trust(tools);
    const reads = trustedTextReads(bed);

    await expect(
      bed.tools.startQuestions({ root: TOOL_BED_ROOT, tools }),
    ).resolves.toEqual([]);

    expect(reads).not.toHaveBeenCalled();
  });

  it("reads the trusted texts once, however many tools it asks about", async () => {
    await trust(await offered());
    bed.toolDisk.put(`${PROJECT_TOOLS}/tool-0.py`, "print('other')\n");
    bed.toolDisk.put(`${PROJECT_TOOLS}/tool-1.py`, "print('other')\n");
    bed.toolDisk.put(`${PROJECT_TOOLS}/zoom.py`, "print('new')\n");
    const tools = await bed.tools.projectAt({
      root: TOOL_BED_ROOT,
      commit: null,
    });
    const reads = trustedTextReads(bed);

    await expect(
      bed.tools.startQuestions({ root: TOOL_BED_ROOT, tools }),
    ).resolves.toMatchObject([
      { name: "tool-0", reason: "changed", diff: { added: 1, removed: 1 } },
      { name: "tool-1", reason: "changed", diff: { added: 1, removed: 1 } },
      { name: "zoom", reason: "new", diff: null },
    ]);

    expect(reads).toHaveBeenCalledOnce();
  });

  it("looks for the authors a few at a time", async () => {
    const running = { now: 0, most: 0 };
    vi.spyOn(
      bed.module.get(RepoService, { strict: false }),
      "lastChangeOf",
    ).mockImplementation(async () => {
      running.now += 1;
      running.most = Math.max(running.most, running.now);
      await new Promise(setImmediate);
      running.now -= 1;
      return { author: "Ada", at: new Date(0) };
    });

    const questions = await bed.tools.startQuestions({
      root: TOOL_BED_ROOT,
      tools: await offered(40),
    });

    expect(questions.map(({ changedBy }) => changedBy)).toEqual(
      Array.from({ length: 40 }, () => "Ada"),
    );
    expect(running.most).toBeLessThanOrEqual(8);
  });

  it("asks without the authors that take too long to find", async () => {
    vi.spyOn(
      bed.module.get(RepoService, { strict: false }),
      "lastChangeOf",
    ).mockImplementation(({ path }) =>
      path.endsWith("tool-0.py")
        ? Promise.resolve({ author: "Ada", at: new Date(0) })
        : new Promise(() => {}),
    );

    await expect(
      bed.tools.startQuestions({
        root: TOOL_BED_ROOT,
        tools: await offered(2),
      }),
    ).resolves.toMatchObject([
      { name: "tool-0", changedBy: "Ada", changedAt: new Date(0) },
      { name: "tool-1", changedBy: null, changedAt: null },
    ]);
  });
});
