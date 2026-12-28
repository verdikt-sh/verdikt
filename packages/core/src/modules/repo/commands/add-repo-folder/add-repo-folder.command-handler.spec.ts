import { AddRepoFolderCommand } from "@repo/core/modules/repo/commands/add-repo-folder/add-repo-folder.command";
import { DisconnectRepoCommand } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command";
import { RepoNotARepositoryException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { ListReposQuery } from "@repo/core/modules/repo/queries/list-repos/list-repos.query";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = "/code/platform";

describe("AddRepoFolderCommandHandler", () => {
  let bed: TaskCreationBed;

  beforeEach(async () => {
    bed = await bootTaskCreation();
    bed.git.addRepository({
      root: ROOT,
      folders: [`${ROOT}/src`],
      userName: "Ada Lovelace",
    });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("adds the repo around the folder given, and gives it back when it is there already", async () => {
    const added = await bed.commands.execute(
      new AddRepoFolderCommand({ path: `${ROOT}/src` }),
    );
    const again = await bed.commands.execute(
      new AddRepoFolderCommand({ path: ROOT }),
    );

    expect(added).toMatchObject({ name: "platform", root: ROOT });
    expect(again).toEqual(added);
    await expect(bed.queries.execute(new ListReposQuery())).resolves.toEqual({
      repos: [added],
    });
  });

  it("brings back a disconnected repo under the id it had", async () => {
    const add = new AddRepoFolderCommand({ path: ROOT });
    const { id } = await bed.commands.execute(add);
    await bed.commands.execute(new DisconnectRepoCommand({ repoId: id }));

    await expect(bed.commands.execute(add)).resolves.toMatchObject({ id });
  });

  it("refuses a folder outside of any repository, and a path that depends on where it is read", async () => {
    await expect(
      bed.commands.execute(new AddRepoFolderCommand({ path: "/elsewhere" })),
    ).rejects.toBeInstanceOf(RepoNotARepositoryException);
    await expect(
      bed.commands.execute(new AddRepoFolderCommand({ path: "src" })),
    ).rejects.toMatchObject({ code: "GENERIC.ARGUMENT_INVALID" });
  });
});
