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

  describe("the base a new task starts from", () => {
    const ROOT = "/code/platform";
    const PUSHED = "c".repeat(40);

    async function added(originHead: string | null): Promise<string> {
      bed.git.addRepository({ root: ROOT, originHead });
      bed.picker.answer(ROOT);
      return (await bed.commands.execute(new AddRepoCommand()))?.id ?? "";
    }

    it("fetches the base ref first, even right after another fetch, and counts it as the repo's fetch", async () => {
      const repos = bed.module.get(RepoService);
      const repo = await repos.get(await added("origin/main"));
      await repos.freshBase(repo);
      bed.git.pushToOrigin({ root: ROOT, commit: PUSHED, tree: {} });

      const base = await repos.freshBase(repo);
      repos.fetchBase(repo);

      expect(base).toEqual({
        ref: "origin/main",
        commit: PUSHED,
        remote: "origin",
        fetch: "fetched",
        fetchedAt: bed.clock.now(),
      });
      expect(bed.git.fetchesOf(ROOT)).toBe(2);
    });

    it("starts from the copy last fetched when the fetch fails, and says when that was", async () => {
      const repos = bed.module.get(RepoService);
      const repo = await repos.get(await added("origin/main"));
      const lastFetched = new Date("2026-11-14T08:00:00.000Z");
      bed.git.lastFetches.set(ROOT, lastFetched);
      bed.git.offline = true;

      await expect(repos.freshBase(repo)).resolves.toEqual({
        ref: "origin/main",
        commit: bed.git.headOf(ROOT),
        remote: "origin",
        fetch: "failed",
        fetchedAt: lastFetched,
      });
    });

    it("starts a repo with no base ref from the branch checked out in the clone, fetching nothing", async () => {
      const repos = bed.module.get(RepoService);
      const repo = await repos.get(await added(null));

      await expect(repos.freshBase(repo)).resolves.toEqual({
        ref: "main",
        commit: bed.git.headOf(ROOT),
        remote: null,
        fetch: null,
        fetchedAt: null,
      });
      expect(bed.git.fetchesOf(ROOT)).toBe(0);
    });

    it("names the ref a new task would start from without fetching it", async () => {
      const repos = bed.module.get(RepoService);
      const remote = await repos.get(await added("origin/main"));

      await expect(repos.startingRef(remote)).resolves.toEqual({
        ref: "origin/main",
        isBaseRef: true,
      });
      bed.git.addRepository({ root: "/code/local", originHead: null });
      await expect(
        repos.startingRef({ ...remote, root: "/code/local" }),
      ).resolves.toEqual({ ref: "main", isBaseRef: false });
      expect(bed.git.fetchesOf(ROOT)).toBe(0);
    });
  });

  describe("the address of a file on GitHub", () => {
    const FILE = ".verdikt/flows/ship.yaml";

    async function addressIn(
      originUrl: string | null,
      originHead: string | null = null,
    ): Promise<string | null> {
      bed.git.addRepository({ root: "/code/hosted", originUrl, originHead });
      return bed.module
        .get(RepoService)
        .gitHubFileUrlOf({ root: "/code/hosted", path: FILE });
    }

    it("points a clone over ssh at the default branch its origin names", async () => {
      await expect(
        addressIn("git@github.com:northwind/platform.git", "origin/trunk"),
      ).resolves.toBe(
        "https://github.com/northwind/platform/blob/trunk/.verdikt/flows/ship.yaml",
      );
    });

    it("points a clone over https at the default branch its origin names", async () => {
      await expect(
        addressIn("https://github.com/Northwind/platform.git", "origin/main"),
      ).resolves.toBe(
        "https://github.com/Northwind/platform/blob/main/.verdikt/flows/ship.yaml",
      );
    });

    it("lets GitHub pick the default branch when the clone does not know it", async () => {
      await expect(
        addressIn("git@github.com:northwind/platform.git"),
      ).resolves.toBe(
        "https://github.com/northwind/platform/blob/HEAD/.verdikt/flows/ship.yaml",
      );
    });

    it("gives no address for a repo hosted elsewhere than GitHub", async () => {
      await expect(
        addressIn("git@gitlab.com:northwind/platform.git", "origin/main"),
      ).resolves.toBeNull();
    });

    it("gives no address for a repo with no origin", async () => {
      await expect(addressIn(null)).resolves.toBeNull();
    });

    it("points a file of a named GitHub repository at its default branch", () => {
      expect(
        bed.module.get(RepoService).gitHubFileUrl({
          repository: "northwind/agent-skills",
          path: "flows/review.yaml",
        }),
      ).toBe(
        "https://github.com/northwind/agent-skills/blob/HEAD/flows/review.yaml",
      );
    });
  });
});
