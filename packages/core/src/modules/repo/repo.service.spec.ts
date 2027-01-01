import { setImmediate } from "node:timers/promises";

import type { GitFetchOutcome } from "@repo/core/modules/git/git.service";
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
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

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

async function settled(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await setImmediate();
  }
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
      await repos.freshStart(repo, null);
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
      { how: "is refused", fetch: () => Promise.resolve("unheard" as const) },
      { how: "throws", fetch: () => Promise.reject(new Error("offline")) },
    ])("ends when the fetch $how", async ({ fetch }) => {
      vi.spyOn(bed.git, "fetch").mockImplementation(fetch);

      await expect(repos.freshStart(repo, null)).resolves.toBeUndefined();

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

  describe("a remote that never answers", () => {
    const ROOT = "/code/platform";
    const PUSHED = "c".repeat(40);
    let repos: RepoService;
    let repo: RepoView;
    let fetch: MockInstance<TaskCreationBed["git"]["fetch"]>;

    beforeEach(async () => {
      repos = bed.module.get(RepoService);
      const { id } = await bed.addRepo({
        root: ROOT,
        remotes: { origin: ["main", "next"], upstream: ["main"] },
      });
      repo = await repos.get(id);
      fetch = vi.spyOn(bed.git, "fetch");
    });

    function hang(): PromiseWithResolvers<GitFetchOutcome> {
      const held = Promise.withResolvers<GitFetchOutcome>();
      fetch.mockReturnValueOnce(held.promise);
      return held;
    }

    async function waitedFor(startRef: string | null = null): Promise<number> {
      const from = bed.clock.now().getTime();
      const ended = vi.fn<() => void>();
      const asked = repos.freshStart(repo, startRef).then(ended);
      await settled();
      while (ended.mock.calls.length === 0) {
        bed.clock.advance(1000);
        await settled();
      }
      await asked;
      return (bed.clock.now().getTime() - from) / 1000;
    }

    async function firstTaskEnds(outcome: GitFetchOutcome): Promise<void> {
      const first = hang();
      await expect(waitedFor()).resolves.toBe(90);
      bed.clock.advance(30 * 1000);
      first.resolve(outcome);
      await settled();
    }

    it("holds the first task ninety seconds, and the next ones five", async () => {
      await firstTaskEnds("unheard");
      hang();
      hang();

      await expect(waitedFor()).resolves.toBe(5);
      await expect(waitedFor("refs/remotes/origin/next")).resolves.toBe(5);
    });

    it("gives the first task after it is back what was pushed, whatever still hangs", async () => {
      await firstTaskEnds("unheard");
      hang();
      await waitedFor();
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED, tree: {} });

      await expect(waitedFor()).resolves.toBe(0);

      expect((await repos.base(repo))?.commit).toBe(PUSHED);
      hang();
      await expect(waitedFor()).resolves.toBe(90);
    });

    it("is not a slow one, which was heard and is waited for in full each time", async () => {
      await firstTaskEnds("failed");

      hang();
      await expect(waitedFor()).resolves.toBe(90);
    });

    it.each(["done", "failed"] as const)(
      "is waited for in full again once a late fetch heard it and ended %s",
      async (outcome) => {
        await firstTaskEnds("unheard");
        const late = hang();
        await expect(waitedFor()).resolves.toBe(5);
        late.resolve(outcome);
        await settled();

        hang();
        await expect(waitedFor()).resolves.toBe(90);
      },
    );

    it("is waited for in full by the task that hears it, which then starts from what it sent", async () => {
      await firstTaskEnds("unheard");
      const slow = hang();
      const ended = vi.fn<() => void>();
      const asked = repos.freshStart(repo, null).then(ended);
      await settled();
      bed.clock.advance(4000);
      fetch.mock.calls.at(-1)?.[0].onHeard?.();
      bed.clock.advance(20 * 1000);
      await settled();
      expect(ended).not.toHaveBeenCalled();
      slow.resolve("done");

      await asked;

      expect(ended).toHaveBeenCalledOnce();
    });

    it("stays back when a fetch that hung from before ends after it answered", async () => {
      await firstTaskEnds("unheard");
      const old = hang();
      await waitedFor();
      await expect(waitedFor()).resolves.toBe(0);
      bed.clock.advance(120 * 1000);
      old.resolve("unheard");
      await settled();

      hang();
      await expect(waitedFor()).resolves.toBe(90);
    });

    it("is tried again as the user writes, whatever still hangs or just failed", async () => {
      const first = hang();
      repos.fetchAhead(repo, null);
      await settled();
      bed.clock.advance(120 * 1000);
      first.resolve("unheard");
      await settled();
      hang();
      await waitedFor();
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED, tree: {} });
      const calls = fetch.mock.calls.length;

      repos.fetchAhead(repo, null);
      await settled();

      expect(fetch).toHaveBeenCalledTimes(calls + 1);
      await expect(waitedFor()).resolves.toBe(0);
      expect((await repos.base(repo))?.commit).toBe(PUSHED);
      expect(fetch).toHaveBeenCalledTimes(calls + 1);
    });

    it("has one fetch as the user writes every ten seconds at most while each hangs", async () => {
      await firstTaskEnds("unheard");
      const calls = fetch.mock.calls.length;
      for (let second = 0; second < 30; second += 5) {
        hang();
        repos.fetchAhead(repo, null);
        await settled();
        bed.clock.advance(5000);
      }

      expect(fetch).toHaveBeenCalledTimes(calls + 3);
    });

    it("is known from a connection that times out before the ninety seconds", async () => {
      const refused = hang();
      const asked = repos.freshStart(repo, null);
      await settled();
      bed.clock.advance(75 * 1000);
      refused.resolve("unheard");
      await asked;

      hang();
      await expect(waitedFor()).resolves.toBe(5);
    });

    it("is not one that refuses at once, as a machine offline does", async () => {
      fetch.mockResolvedValueOnce("unheard");
      await expect(waitedFor()).resolves.toBe(0);

      hang();
      await expect(waitedFor()).resolves.toBe(90);
    });

    it("shortens the wait of no other remote", async () => {
      await firstTaskEnds("unheard");

      hang();
      await expect(waitedFor("refs/remotes/upstream/main")).resolves.toBe(90);
    });
  });

  describe("fetchAhead", () => {
    const ROOT = "/code/platform";
    const PUSHED = "c".repeat(40);
    const PUSHED_SINCE = "d".repeat(40);
    let repos: RepoService;
    let repo: RepoView;
    let fetchNow: TaskCreationBed["git"]["fetch"];
    let fetch: MockInstance<TaskCreationBed["git"]["fetch"]>;

    beforeEach(async () => {
      repos = bed.module.get(RepoService);
      const { id } = await bed.addRepo({
        root: ROOT,
        branches: ["main"],
        remotes: { origin: ["main", "next"], upstream: ["main"] },
      });
      repo = await repos.get(id);
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED, tree: {} });
      fetchNow = bed.git.fetch.bind(bed.git);
      fetch = vi.spyOn(bed.git, "fetch");
    });

    function holdNextFetch(): PromiseWithResolvers<void> {
      const held = Promise.withResolvers<void>();
      fetch.mockImplementationOnce(async (input) => {
        await held.promise;
        return fetchNow(input);
      });
      return held;
    }

    async function commit(): Promise<string | null> {
      return (await repos.base(repo))?.commit ?? null;
    }

    async function ahead(startRef: string | null = null): Promise<void> {
      const calls = fetch.mock.calls.length;
      repos.fetchAhead(repo, startRef);
      await vi.waitFor(() => {
        expect(fetch).toHaveBeenCalledTimes(calls + 1);
      });
      await settled();
    }

    it("spares the new task its fetch for ten seconds, then no longer", async () => {
      await ahead();
      await expect(commit()).resolves.toBe(PUSHED);
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED_SINCE, tree: {} });

      bed.clock.advance(10 * 1000 - 1);
      await repos.freshStart(repo, null);
      await expect(commit()).resolves.toBe(PUSHED);
      expect(fetch).toHaveBeenCalledTimes(1);

      bed.clock.advance(1);
      await repos.freshStart(repo, null);
      await expect(commit()).resolves.toBe(PUSHED_SINCE);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("counts the ten seconds from its start, whatever time the remote took", async () => {
      const held = holdNextFetch();
      repos.fetchAhead(repo, null);
      await settled();
      bed.clock.advance(25 * 1000);
      held.resolve();
      await settled();
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED_SINCE, tree: {} });

      await repos.freshStart(repo, null);

      await expect(commit()).resolves.toBe(PUSHED_SINCE);
    });

    it("spares nothing once the clock went back before it", async () => {
      await ahead();
      bed.clock.advance(-60 * 60 * 1000);

      await repos.freshStart(repo, null);

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("fetches again each time it is asked, so that a long draft stays fresh", async () => {
      await ahead();
      bed.clock.advance(5 * 1000);
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED_SINCE, tree: {} });

      await ahead();
      bed.clock.advance(8 * 1000);
      await repos.freshStart(repo, null);

      await expect(commit()).resolves.toBe(PUSHED_SINCE);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("is one fetch for two windows that ask at once", async () => {
      const held = holdNextFetch();
      repos.fetchAhead(repo, null);
      repos.fetchAhead(repo, null);
      await settled();
      repos.fetchAhead(repo, null);
      await settled();
      held.resolve();
      await settled();

      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it.each([
      { first: "the one ahead", aheadFirst: true },
      { first: "that of the new task", aheadFirst: false },
    ])(
      "still under way at the launch, lets the first to succeed start the task: $first",
      async ({ aheadFirst }) => {
        const heldAhead = holdNextFetch();
        const heldOwn = holdNextFetch();
        repos.fetchAhead(repo, null);
        await settled();
        const asked = repos.freshStart(repo, null);
        await settled();
        (aheadFirst ? heldAhead : heldOwn).resolve();

        await asked;

        await expect(commit()).resolves.toBe(PUSHED);
        expect(fetch).toHaveBeenCalledTimes(2);
        heldAhead.resolve();
        heldOwn.resolve();
        await settled();
      },
    );

    it("does not start the task when it began too long ago, however soon it ends", async () => {
      const heldAhead = holdNextFetch();
      const heldOwn = holdNextFetch();
      const ended = vi.fn<() => void>();
      repos.fetchAhead(repo, null);
      await settled();
      bed.clock.advance(10 * 1000);
      const asked = repos.freshStart(repo, null).then(ended);
      await settled();
      heldAhead.resolve();
      await settled();
      expect(ended).not.toHaveBeenCalled();

      heldOwn.resolve();
      await asked;

      expect(ended).toHaveBeenCalledOnce();
    });

    it("may not ask the user anything, where the fetch of a new task may", async () => {
      await ahead();
      bed.clock.advance(60 * 1000);
      await repos.freshStart(repo, null);

      expect(fetch.mock.calls.map(([{ unattended }]) => unattended)).toEqual([
        true,
        false,
      ]);
    });

    it("leaves the new task to wait for its own fetch when it fails first", async () => {
      const refused = Promise.withResolvers<GitFetchOutcome>();
      fetch.mockReturnValueOnce(refused.promise);
      const held = holdNextFetch();
      const ended = vi.fn<() => void>();
      repos.fetchAhead(repo, null);
      await settled();
      const asked = repos.freshStart(repo, null).then(ended);
      await settled();
      refused.resolve("failed");
      await settled();
      expect(ended).not.toHaveBeenCalled();
      held.resolve();

      await asked;

      await expect(commit()).resolves.toBe(PUSHED);
    });

    it("leaves a remote that failed alone for five minutes", async () => {
      fetch.mockResolvedValueOnce("failed");
      await ahead();

      bed.clock.advance(5 * 60 * 1000 - 1);
      repos.fetchAhead(repo, null);
      await settled();
      expect(fetch).toHaveBeenCalledTimes(1);

      bed.clock.advance(1);
      await ahead();
      await expect(commit()).resolves.toBe(PUSHED);
    });

    it("lets a new task wait ninety seconds at most when both hang", async () => {
      const held = [holdNextFetch(), holdNextFetch()];
      const ended = vi.fn<() => void>();
      repos.fetchAhead(repo, null);
      await settled();
      const asked = repos.freshStart(repo, null).then(ended);

      bed.clock.advance(89 * 1000);
      await settled();
      expect(ended).not.toHaveBeenCalled();
      bed.clock.advance(1000);
      await asked;

      expect(ended).toHaveBeenCalledOnce();
      for (const one of held) one.resolve();
      await settled();
    });

    it("spares only the remote and the repo it fetched", async () => {
      const { id } = await bed.addRepo({
        root: "/code/widget",
        remotes: { origin: ["main"] },
      });
      await ahead("refs/remotes/upstream/main");

      await repos.freshStart(repo, "refs/remotes/origin/next");
      await repos.freshStart(await repos.get(id), null);
      await repos.freshStart(repo, "refs/remotes/upstream/main");

      expect(
        fetch.mock.calls.map(([{ root, remote }]) => `${root} ${remote}`),
      ).toEqual([
        "/code/platform upstream",
        "/code/platform origin",
        "/code/widget origin",
      ]);
    });

    it("does not let the fetch of another task spare the next one", async () => {
      await repos.freshStart(repo, null);

      await repos.freshStart(repo, null);

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("fetches nothing for a local branch, nor for a repo without a remote", async () => {
      const { id } = await bed.addRepo({ root: "/code/local" });

      repos.fetchAhead(repo, "refs/heads/main");
      repos.fetchAhead(await repos.get(id), null);
      await settled();

      expect(fetch).not.toHaveBeenCalled();
    });

    it("counts as the fetch of the repo for five minutes", async () => {
      await ahead();

      repos.fetchBase(repo);
      await settled();

      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });
});
