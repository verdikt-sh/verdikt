import { setImmediate } from "node:timers/promises";

import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import { DisconnectRepoCommand } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command";
import {
  BranchGoneException,
  RepoGoneException,
} from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import {
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function namesOf(views: { name: string }[]): string[] {
  return views.map(({ name }) => name);
}

function holdFetch(git: TaskCreationBed["git"]): PromiseWithResolvers<void> {
  const held = Promise.withResolvers<void>();
  const fetch = git.fetch.bind(git);
  vi.spyOn(git, "fetch").mockImplementation(async (input) => {
    await held.promise;
    return fetch(input);
  });
  return held;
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

  it("gives the connected repos by remote, the first of two clones for theirs, and leaves out one with no remote", async () => {
    const originUrl = "git@example.com:northwind/platform.git";
    const first = await bed.addRepo({ root: "/code/platform", originUrl });
    await bed.addRepo({ root: "/code/second", originUrl });
    await bed.addRepo({ root: "/code/notes" });

    expect(await bed.module.get(RepoService).idsByRemote()).toEqual(
      new Map([["example.com/northwind/platform", first.id]]),
    );
  });

  describe("freshStart", () => {
    const ROOT = "/code/platform";
    const PUSHED = "c".repeat(40);
    let repos: RepoService;
    let repo: RepoView;

    beforeEach(async () => {
      repos = bed.module.get(RepoService);
      const { id } = await bed.addRepo({
        root: ROOT,
        branches: ["main"],
        remotes: { origin: ["main", "next"], upstream: ["main"] },
      });
      repo = await repos.get(id);
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED, tree: {} });
    });

    async function commit(): Promise<string | null> {
      return (await repos.base(repo))?.commit ?? null;
    }

    it("waits for what was pushed, even right after another fetch, and counts as the repo's fetch", async () => {
      await expect(repos.freshStart(repo, null)).resolves.toBe(true);
      await expect(commit()).resolves.toBe(PUSHED);
      const pushedSince = "d".repeat(40);
      bed.git.pushToOrigin({ root: ROOT, commit: pushedSince, tree: {} });

      await repos.freshStart(repo, null);
      repos.fetchBase(repo);

      await expect(commit()).resolves.toBe(pushedSince);
      expect(bed.git.fetchesOf(ROOT)).toBe(2);
    });

    it.each([
      { startRef: null, remotes: ["origin"] },
      { startRef: "refs/remotes/origin/next", remotes: ["origin"] },
      { startRef: "refs/remotes/upstream/main", remotes: ["upstream"] },
      { startRef: "refs/heads/main", remotes: [] },
    ])(
      "fetches $remotes for a task that starts from $startRef",
      async ({ startRef, remotes }) => {
        const fetch = vi.spyOn(bed.git, "fetch");

        await repos.freshStart(repo, startRef);

        expect(fetch.mock.calls.map(([{ remote }]) => remote)).toEqual(remotes);
      },
    );

    it("fetches the chosen branch of a repo that has no base ref", async () => {
      const { id } = await bed.addRepo({
        root: "/code/widget",
        remotes: { origin: ["trunk"] },
      });

      await repos.freshStart(await repos.get(id), "refs/remotes/origin/trunk");

      expect(bed.git.fetchesOf("/code/widget")).toBe(1);
    });

    it("fetches nothing for a repo without a remote", async () => {
      const { id } = await bed.addRepo({ root: "/code/local" });
      const fetch = vi.spyOn(bed.git, "fetch");

      await repos.freshStart(await repos.get(id), null);

      expect(fetch).not.toHaveBeenCalled();
    });

    it.each([
      { how: "is refused", fetch: () => Promise.resolve(false) },
      { how: "throws", fetch: () => Promise.reject(new Error("offline")) },
    ])("ends when the fetch $how", async ({ fetch }) => {
      vi.spyOn(bed.git, "fetch").mockImplementation(fetch);

      await expect(repos.freshStart(repo, null)).resolves.toBe(false);

      await expect(commit()).resolves.not.toBe(PUSHED);
    });

    it("stops waiting after ninety seconds, and lets the fetch end behind", async () => {
      const held = holdFetch(bed.git);
      const ended = vi.fn<() => void>();
      const asked = repos.freshStart(repo, null).then(ended);

      bed.clock.advance(89 * 1000);
      await setImmediate();
      expect(ended).not.toHaveBeenCalled();
      bed.clock.advance(1000);
      await asked;

      await expect(commit()).resolves.not.toBe(PUSHED);
      held.resolve();
      await vi.waitFor(async () => {
        await expect(commit()).resolves.toBe(PUSHED);
      });
    });

    it("joins the fetch already under way rather than run a second one", async () => {
      const held = holdFetch(bed.git);
      repos.fetchBase(repo);
      const asked = repos.freshStart(repo, null);
      held.resolve();

      await asked;

      await expect(commit()).resolves.toBe(PUSHED);
      expect(bed.git.fetchesOf(ROOT)).toBe(1);
    });
  });
});
