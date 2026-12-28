import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { CoreAnswers } from "@repo/host/test/core-answers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000b201";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000b201";
const AS = ["--task", TASK];
const IN_PARTS = [
  "version: 2",
  "steps:",
  "  - id: try",
  "    run: ./scripts/check.sh",
  "    foreach: |",
  "      careful",
  "      terse",
  "  - choose: ${{ steps.try.outputs }}",
  "    ask: Which one?",
  "",
].join("\n");

const STEP = {
  fromStart: true,
  variants: [
    {
      slug: "careful",
      added: 4,
      removed: 1,
      files: [{ path: "a.ts", change: "modified", added: 4, removed: 1 }],
      artifacts: [],
    },
    { slug: "terse", added: 0, removed: 0, files: [], artifacts: [] },
  ],
  documents: [
    {
      name: "plan.md",
      path: "t/plan.md",
      bytes: 12,
      at: "2026-12-01T10:00:00.000Z",
    },
  ],
};

describe("the commands of the variants of a step", () => {
  let bed: CommandBed;
  let answers: CoreAnswers;

  beforeEach(async () => {
    bed = await bootCommands();
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "parts", text: IN_PARTS },
    ]);
    fakeFlowDiskOf(bed.app).putScripts(COMMAND_ROOT, {
      "scripts/check.sh": "#!/bin/sh\nexit 0\n",
    });
    await bed.run(["flow", "trust", "parts"]);
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "/parts" });
    await vi.waitUntil(async () => {
      const { out } = await bed.run(["run", "list", "--json"]);
      return out.includes(".verdikt/runs/r1/try/terse");
    });
    answers = new CoreAnswers(bed.services, { getVariantStep: STEP });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("prints every variant of a step in one call, then only the one asked", async () => {
    const all = await bed.run(["variant", "changes", "try", ...AS]);
    expect(all.exit).toBe(0);
    expect(all.out).toMatch(/^try\/careful, \+4 -1:$/mu);
    expect(all.out).toMatch(/^a\.ts +changed +4 +1$/mu);
    expect(all.out).toContain("try/terse:\nIt changed no file.");
    expect(all.out).toMatch(/Of the whole step:\n[^\n]+\nplan\.md/u);

    const one = await bed.run([
      "variant",
      "changes",
      "try",
      "--variant",
      "terse",
      ...AS,
    ]);
    expect(one.out).toBe("try/terse:\nIt changed no file.");
  });

  it("names what it does not know, and says when the changes are gone", async () => {
    await expect(
      bed.run(["variant", "changes", "build", ...AS]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["variant", "changes", "try", "--variant", "bold", ...AS]),
    ).resolves.toMatchObject({ exit: 1 });
    answers.set("getVariantStep", null);
    await expect(
      bed.run(["variant", "changes", "try", ...AS]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("not here any more"),
    });
  });
});
