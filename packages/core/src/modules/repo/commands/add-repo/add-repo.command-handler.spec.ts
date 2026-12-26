import { ofType } from "@nestjs/cqrs";
import { GitMissingException } from "@repo/core/libs/exceptions/exception";
import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import { DisconnectRepoCommand } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import { RepoNotARepositoryException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { ListReposQuery } from "@repo/core/modules/repo/queries/list-repos/list-repos.query";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = "/code/platform";

describe("AddRepoCommandHandler", () => {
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

  it("adds the repo around the folder picked, named after its root, with the first name of its branches", async () => {
    bed.picker.answer(`${ROOT}/src`);

    const added = await bed.commands.execute(new AddRepoCommand());

    expect(added).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/u),
      name: "platform",
      firstName: "ada",
      root: ROOT,
      startBranch: null,
    });
    await expect(bed.queries.execute(new ListReposQuery())).resolves.toEqual({
      repos: [added],
    });
  });

  it("adds nothing when the user cancels the picker", async () => {
    bed.picker.answer(null);

    await expect(
      bed.commands.execute(new AddRepoCommand()),
    ).resolves.toBeNull();
    await expect(bed.queries.execute(new ListReposQuery())).resolves.toEqual({
      repos: [],
    });
  });

  it("refuses a folder that is not in a git repository", async () => {
    bed.picker.answer("/code/notes");

    await expect(
      bed.commands.execute(new AddRepoCommand()),
    ).rejects.toBeInstanceOf(RepoNotARepositoryException);
    await expect(bed.queries.execute(new ListReposQuery())).resolves.toEqual({
      repos: [],
    });
  });

  it("brings a disconnected repo back as it was, with its id", async () => {
    bed.picker.answer(ROOT);
    bed.picker.answer(ROOT);
    const first = await bed.commands.execute(new AddRepoCommand());
    const repoId = first?.id ?? "";

    await bed.commands.execute(new DisconnectRepoCommand({ repoId }));

    await expect(bed.queries.execute(new ListReposQuery())).resolves.toEqual({
      repos: [],
    });
    await expect(bed.module.get(RepoService).get(repoId)).resolves.toEqual({
      id: repoId,
      root: ROOT,
      name: "platform",
      startRef: null,
    });
    await expect(bed.commands.execute(new AddRepoCommand())).resolves.toEqual(
      first,
    );
    await expect(bed.queries.execute(new ListReposQuery())).resolves.toEqual({
      repos: [first],
    });
  });

  it("gives back the repo it already knows, for any folder of it", async () => {
    bed.picker.answer(ROOT);
    bed.picker.answer(`${ROOT}/src`);

    const first = await bed.commands.execute(new AddRepoCommand());
    const again = await bed.commands.execute(new AddRepoCommand());

    expect(again).toEqual(first);
    expect(
      (await bed.queries.execute(new ListReposQuery())).repos,
    ).toHaveLength(1);
  });

  it("announces a repo it did not have, and not one it already knows", async () => {
    const announced: string[] = [];
    bed.events.pipe(ofType(RepoAddedEvent)).subscribe((event) => {
      announced.push(event.repoId);
    });
    bed.picker.answer(ROOT);
    bed.picker.answer(`${ROOT}/src`);

    const added = await bed.commands.execute(new AddRepoCommand());
    await bed.commands.execute(new AddRepoCommand());

    expect(announced).toEqual([added?.id]);
  });

  it("lets a missing git be known", async () => {
    vi.spyOn(bed.git, "findRepository").mockRejectedValue(
      new GitMissingException("no git on the PATH"),
    );
    bed.picker.answer(ROOT);

    await expect(
      bed.commands.execute(new AddRepoCommand()),
    ).rejects.toBeInstanceOf(GitMissingException);
  });
});
