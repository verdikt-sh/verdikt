import { RunToolCommand } from "@repo/core/modules/tool/commands/run-tool/run-tool.command";
import { ToolTrustNeedsPersonException } from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import {
  bootTools,
  PERSONAL_TOOLS,
  type ToolBed,
} from "@repo/core/test-utils/tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("RunToolCommand", () => {
  let bed: ToolBed;

  beforeEach(async () => {
    bed = await bootTools();
    bed.toolDisk.put(`${PERSONAL_TOOLS}/notes/today.py`, "# Today.\n");
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function run(by: { trusts: boolean; byPerson: boolean }) {
    return bed.commands.execute(
      new RunToolCommand({
        repoId: null,
        name: "notes/today",
        given: { values: {}, arguments: [] },
        shown: { level: "personal", fingerprint: "another" },
        conversationId: null,
        ...by,
      }),
    );
  }

  it("lets only a person trust a tool", async () => {
    const started = vi.spyOn(bed.tools, "run");

    await expect(run({ trusts: true, byPerson: false })).rejects.toThrow(
      ToolTrustNeedsPersonException,
    );
    expect(started).not.toHaveBeenCalled();
  });

  it("starts for anyone what asks for no trust, and what a person trusts", async () => {
    await expect(run({ trusts: false, byPerson: false })).resolves.toEqual({
      kind: "changed",
    });
    await expect(run({ trusts: true, byPerson: true })).resolves.toEqual({
      kind: "changed",
    });
  });
});
