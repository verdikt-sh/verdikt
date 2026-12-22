import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { OpenAgentFileCommand } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.command";
import { fakeOpenInOf } from "@repo/core/test-utils/open-in-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = "/code/northwind-api";

describe("OpenAgentFileCommand", () => {
  let bed: TaskCreationBed;
  let repoId: string;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    repoId = (await bed.addRepo({ root: ROOT })).id;
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("opens an agent file of the repo's checkout in the default editor, from the repo's root", async () => {
    await expect(
      bed.commands.execute(
        new OpenAgentFileCommand({ repoId, path: "AGENTS.md" }),
      ),
    ).resolves.toMatchObject({ name: "Finder" });
    expect(fakeOpenInOf(bed.module).launcher.plans[0]?.args).toEqual([
      `${ROOT}/AGENTS.md`,
    ]);
  });

  it("refuses a path that is not an agent file, and opens nothing", async () => {
    for (const path of ["../../etc/hosts", "README.md"]) {
      await expect(
        bed.commands.execute(new OpenAgentFileCommand({ repoId, path })),
      ).rejects.toBeInstanceOf(ArgumentInvalidException);
    }
    expect(fakeOpenInOf(bed.module).launcher.plans).toEqual([]);
  });
});
