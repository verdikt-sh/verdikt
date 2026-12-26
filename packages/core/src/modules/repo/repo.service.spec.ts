import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import { DisconnectRepoCommand } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command";
import {
  BranchGoneException,
  RepoGoneException,
} from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

function namesOf(views: { name: string }[]): string[] {
  return views.map(({ name }) => name);
}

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
      startRef: null,
    });
  });

  it("reads the commit of the branch asked for, and that of the base ref when none is", async () => {
    await bed.addRepo({
      root: "/code/platform",
      remotes: { origin: ["main", "feat/login"] },
    });
    const ref = "refs/remotes/origin/feat/login";
    const commit = "f".repeat(40);
    bed.git.commitBranch({ root: "/code/platform", ref, commit, tree: {} });
    const repos = bed.module.get(RepoService);
    const root = "/code/platform";

    const asked = await repos.startAt({ root, ref });

    expect(asked).toEqual({
      ref: "origin/feat/login",
      commit,
      refFile: `/code/platform/.git/${ref}`,
    });
    await expect(repos.startAt({ root, ref: null })).resolves.toEqual(
      await repos.base({ root }),
    );
    await expect(
      repos.startAt({ root, ref: "refs/heads/gone" }),
    ).rejects.toBeInstanceOf(BranchGoneException);
  });

  it("says a repo it does not know is gone", async () => {
    await expect(
      bed.module.get(RepoService).get("0190a3c2-7b1e-7c00-8000-0000000000ff"),
    ).rejects.toBeInstanceOf(RepoGoneException);
  });

  it("gives the connected repos by name, and still knows a disconnected one", async () => {
    for (const root of ["/code/widget", "/code/platform"]) {
      bed.git.addRepository({ root });
      bed.picker.answer(root);
      await bed.commands.execute(new AddRepoCommand());
    }

    const repos = await bed.module.get(RepoService).connected();

    expect(repos.map(({ root, name }) => [root, name])).toEqual([
      ["/code/platform", "platform"],
      ["/code/widget", "widget"],
    ]);

    await bed.commands.execute(
      new DisconnectRepoCommand({ repoId: repos[0]?.id ?? "" }),
    );

    const service = bed.module.get(RepoService);
    expect(namesOf(await service.connected())).toEqual(["widget"]);
    expect(namesOf(await service.known())).toEqual(["platform", "widget"]);
  });

  it("matches the one repo of a remote before one of the same name, and none when two clones could be it", async () => {
    const originUrl = "git@example.com:northwind/platform.git";
    for (const input of [
      { root: "/code/renamed", originUrl },
      { root: "/other/platform" },
    ]) {
      bed.git.addRepository(input);
      bed.picker.answer(input.root);
      await bed.commands.execute(new AddRepoCommand());
    }
    const repos = bed.module.get(RepoService);
    const wanted = {
      remote: "example.com/northwind/platform",
      name: "platform",
    };

    expect((await repos.onlyMatching(wanted))?.root).toBe("/code/renamed");
    expect((await repos.onlyMatching({ ...wanted, remote: null }))?.root).toBe(
      "/other/platform",
    );

    bed.git.addRepository({ root: "/code/second", originUrl });
    bed.picker.answer("/code/second");
    await bed.commands.execute(new AddRepoCommand());

    await expect(repos.onlyMatching(wanted)).resolves.toBeNull();
    await expect(repos.matching(wanted)).resolves.not.toBeNull();
  });
});
