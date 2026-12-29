import { CreateToolFileCommand } from "@repo/core/modules/tool/commands/create-tool-file/create-tool-file.command";
import {
  ToolFileNotOpenedException,
  ToolFolderOutsideException,
  ToolNameRefusedException,
  ToolNameTakenException,
  ToolNotCreatedException,
} from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import { GetToolQuery } from "@repo/core/modules/tool/queries/get-tool/get-tool.query";
import { saveOpenInList } from "@repo/core/test-utils/open-in-testing";
import {
  bootTools,
  PERSONAL_TOOLS,
  PROJECT_TOOLS,
  type ToolBed,
} from "@repo/core/test-utils/tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("CreateToolFileCommand", () => {
  let bed: ToolBed;

  beforeEach(async () => {
    bed = await bootTools();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function create(repoId: string | null, name: string) {
    return bed.commands.execute(new CreateToolFileCommand({ repoId, name }));
  }

  it("writes a tool that says nothing yet, opens it in the editor, and lists it", async () => {
    await create(bed.repoId, "clients/search");

    expect(bed.launcher.plans[0]?.args).toEqual([
      "-b",
      "dev.zed.Zed",
      `${PROJECT_TOOLS}/clients/search.py`,
    ]);
    await expect(
      bed.queries.execute(
        new GetToolQuery({
          repoId: bed.repoId,
          name: "clients/search",
          conversationId: null,
        }),
      ),
    ).resolves.not.toBeNull();
  });

  it("writes it, and does not run it, when no editor can open it", async () => {
    await saveOpenInList(bed.module, [
      { id: "zed", kind: "editor", name: "Zed", hidden: true },
    ]);

    await expect(create(bed.repoId, "clients/search")).rejects.toThrow(
      ToolFileNotOpenedException,
    );
    expect(bed.launcher.plans).toEqual([]);
  });

  it("writes it in the language its folder uses the most", async () => {
    bed.toolDisk.put(`${PERSONAL_TOOLS}/notes/today.ts`, "// Today.\n");
    bed.toolDisk.put(`${PERSONAL_TOOLS}/clients/a.py`, "# A.\n");
    bed.toolDisk.put(`${PERSONAL_TOOLS}/clients/b.py`, "# B.\n");

    await create(null, "notes/week");

    expect(bed.launcher.plans[0]?.args).toEqual([
      "-b",
      "dev.zed.Zed",
      `${PERSONAL_TOOLS}/notes/week.ts`,
    ]);
  });

  it("tells a folder that leads outside from a name taken", async () => {
    bed.toolDisk.outsideFolders.add(`${PROJECT_TOOLS}/shared`);

    await expect(create(bed.repoId, "shared/search")).rejects.toThrow(
      ToolFolderOutsideException,
    );
    expect(bed.launcher.plans).toEqual([]);
  });

  it("tells a file it could not write from a name taken", async () => {
    bed.toolDisk.isReadOnly = true;

    await expect(create(bed.repoId, "clients/search")).rejects.toThrow(
      ToolNotCreatedException,
    );
    expect(bed.launcher.plans).toEqual([]);
  });

  it("says that the file is written when no editor opens it", async () => {
    vi.spyOn(bed.launcher, "launch").mockResolvedValue({ state: "missing" });

    await expect(create(bed.repoId, "clients/search")).rejects.toThrow(
      ToolFileNotOpenedException,
    );
    await expect(bed.tools.groups()).resolves.toMatchObject({
      groups: [{ tools: [{ name: "clients/search" }] }],
    });
  });

  it("refuses a name a tool cannot carry, or one taken at that place", async () => {
    bed.toolDisk.put(`${PROJECT_TOOLS}/clients/search.sh`, "# Search.\n");

    await expect(create(bed.repoId, "../escape")).rejects.toThrow(
      ToolNameRefusedException,
    );
    await expect(create(bed.repoId, "clients/search")).rejects.toThrow(
      ToolNameTakenException,
    );
    expect(bed.launcher.plans).toEqual([]);
  });
});
