import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("RepoService", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("gives a known repo with its root and its name", async () => {
    bed.git.addRepository({ root: "/code/platform" });
    bed.picker.answer("/code/platform");
    const added = await bed.commands.execute(new AddRepoCommand());

    const repo = await bed.module.get(RepoService).get(added?.id ?? "");

    expect(repo).toEqual({
      id: added?.id,
      root: "/code/platform",
      name: "platform",
    });
  });

  it("says a repo it does not know is gone", async () => {
    await expect(
      bed.module.get(RepoService).get("0190a3c2-7b1e-7c00-8000-0000000000ff"),
    ).rejects.toBeInstanceOf(RepoGoneException);
  });

  it("gives every known repo, by name", async () => {
    for (const root of ["/code/widget", "/code/platform"]) {
      bed.git.addRepository({ root });
      bed.picker.answer(root);
      await bed.commands.execute(new AddRepoCommand());
    }

    const repos = await bed.module.get(RepoService).all();

    expect(repos.map(({ root, name }) => [root, name])).toEqual([
      ["/code/platform", "platform"],
      ["/code/widget", "widget"],
    ]);
  });
});
