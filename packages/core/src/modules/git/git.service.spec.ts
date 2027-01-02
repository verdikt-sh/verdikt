import {
  GitMissingException,
  GitTooOldException,
} from "@repo/core/libs/exceptions/exception";
import { FakeGitHistoryAdapter } from "@repo/core/modules/git/adapters/git-history/fake-git-history.adapter";
import { FakeGitSwitchAdapter } from "@repo/core/modules/git/adapters/git-switch/fake-git-switch.adapter";
import {
  FAKE_GIT,
  FakeGitAdapter,
} from "@repo/core/modules/git/adapters/git/fake-git.adapter";
import { GitService } from "@repo/core/modules/git/git.service";
import type { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { beforeEach, describe, expect, it, vi } from "vitest";

const APPLE_SHIM = "/usr/bin/git";
const FAKE_VERSION = "git version 2.50.0";
const ROOT = "/fake/repo";

function shellWith(path: string): ShellEnvironmentService {
  const shell: Pick<
    ShellEnvironmentService,
    "whenUsable" | "earlyEnvironment" | "agentEnvironment"
  > = {
    whenUsable: () => Promise.resolve(),
    earlyEnvironment: () => null,
    agentEnvironment: (extra) => ({ PATH: path, ...extra }),
  };
  return shell as ShellEnvironmentService;
}

async function isPending(work: Promise<unknown>): Promise<boolean> {
  const pending = Symbol("pending");
  const later = new Promise((resolve) => setImmediate(() => resolve(pending)));
  return (await Promise.race([work, later])) === pending;
}

describe("GitService", () => {
  let port: FakeGitAdapter;

  beforeEach(() => {
    port = new FakeGitAdapter();
    port.addRepository({ root: ROOT, userName: "Ada Lovelace" });
  });

  it("runs every command with the git it found on the agent environment's PATH", async () => {
    const service = new GitService(
      port,
      shellWith("/fake/empty:/fake/bin"),
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );
    const add = vi.spyOn(port, "addWorktree");

    await expect(service.userName(ROOT)).resolves.toBe("Ada Lovelace");
    await expect(service.findRepository(ROOT)).resolves.toEqual({
      root: ROOT,
    });
    await expect(service.defaultBase(ROOT)).resolves.toBe("main");
    await expect(service.branches(ROOT)).resolves.toEqual(["main"]);
    await expect(
      service.addWorktree({
        root: ROOT,
        path: "/fake/worktrees/fix",
        branch: "ada/fix",
        base: "main",
        lockReason: "verdikt:1",
        create: true,
        force: false,
      }),
    ).resolves.toBeNull();

    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ git: FAKE_GIT }),
    );
  });

  it("lists, unlocks, locks, removes and inventories a worktree with the git it found", async () => {
    const service = new GitService(
      port,
      shellWith("/fake/bin"),
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );
    const path = "/fake/worktrees/fix";
    await service.addWorktree({
      root: ROOT,
      path,
      branch: "ada/fix",
      base: "main",
      lockReason: "verdikt:1",
      create: true,
      force: false,
    });
    const calls = [
      vi.spyOn(port, "worktrees"),
      vi.spyOn(port, "unlockWorktree"),
      vi.spyOn(port, "lockWorktree"),
      vi.spyOn(port, "removeWorktree"),
      vi.spyOn(port, "uncommitted"),
      vi.spyOn(port, "branchPlace"),
    ];

    await expect(service.worktrees(ROOT)).resolves.toMatchObject([
      { path: ROOT, main: true },
      { path, branch: "ada/fix", locked: "verdikt:1" },
    ]);
    await expect(service.unlockWorktree({ root: ROOT, path })).resolves.toBe(
      true,
    );
    await expect(
      service.lockWorktree({ root: ROOT, path, reason: "verdikt:1" }),
    ).resolves.toBe(true);
    await expect(
      service.removeWorktree({ root: ROOT, path, force: false }),
    ).resolves.toBe("locked");
    port.dirty(path);
    await expect(
      service.uncommitted({ worktree: path }),
    ).resolves.toMatchObject({ kind: "listed", total: 1 });
    await expect(
      service.branchPlace({ root: ROOT, branch: "ada/fix" }),
    ).resolves.toBe("local");

    for (const call of calls) {
      expect(call).toHaveBeenCalledWith(
        expect.objectContaining({ git: FAKE_GIT }),
      );
    }
  });

  it("probes once, then keeps the git it found", async () => {
    const service = new GitService(
      port,
      shellWith("/fake/bin"),
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );
    const versions = vi.spyOn(port, "version");

    await service.branches(ROOT);
    await service.branches(ROOT);

    expect(versions).toHaveBeenCalledOnce();
  });

  it("refuses when no git is on the PATH, and looks again next time", async () => {
    const service = new GitService(
      port,
      shellWith("/nowhere"),
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );

    await expect(service.branches(ROOT)).rejects.toThrow(GitMissingException);
    port.executables.set("/nowhere/git", "git version 2.40.0");

    await expect(service.branches(ROOT)).resolves.toEqual(["main"]);
  });

  it("never starts Apple's shim when the developer tools are missing", async () => {
    port.executables.set(APPLE_SHIM, "git version 2.39.5 (Apple Git-154)");
    port.developerTools = false;
    const versions = vi.spyOn(port, "version");
    const service = new GitService(
      port,
      shellWith("/usr/bin"),
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );

    await expect(service.branches(ROOT)).rejects.toThrow(GitMissingException);
    expect(versions).not.toHaveBeenCalled();
  });

  it("uses Apple's git when the developer tools are installed", async () => {
    port.executables.set(APPLE_SHIM, "git version 2.39.5 (Apple Git-154)");
    const service = new GitService(
      port,
      shellWith("/usr/bin"),
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );

    await expect(service.branches(ROOT)).resolves.toEqual(["main"]);
  });

  it("asks nothing of the developer tools for another git", async () => {
    port.developerTools = false;
    const service = new GitService(
      port,
      shellWith("/fake/bin"),
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );

    await expect(service.branches(ROOT)).resolves.toEqual(["main"]);
  });

  it("refuses a git that prints no version", async () => {
    port.executables.set(FAKE_GIT, null);
    const service = new GitService(
      port,
      shellWith("/fake/bin"),
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );

    await expect(service.branches(ROOT)).rejects.toThrow(GitMissingException);
  });

  it.each(["something else", "git version two"])(
    "refuses a git whose version cannot be read (%s) as missing, not as too old",
    async (printed) => {
      port.executables.set(FAKE_GIT, printed);
      const service = new GitService(
        port,
        shellWith("/fake/bin"),
        new FakeGitSwitchAdapter(port),
        new FakeGitHistoryAdapter(),
      );

      await expect(service.branches(ROOT)).rejects.toThrow(GitMissingException);
    },
  );

  it.each(["git version 2.37.9", "git version 1.99.0"])(
    "refuses %s, older than 2.38",
    async (printed) => {
      port.executables.set(FAKE_GIT, printed);
      const service = new GitService(
        port,
        shellWith("/fake/bin"),
        new FakeGitSwitchAdapter(port),
        new FakeGitHistoryAdapter(),
      );

      await expect(service.branches(ROOT)).rejects.toThrow(GitTooOldException);
    },
  );

  it.each(["git version 2.38.0", "git version 3.0.0"])(
    "accepts %s",
    async (printed) => {
      port.executables.set(FAKE_GIT, printed);
      const service = new GitService(
        port,
        shellWith("/fake/bin"),
        new FakeGitSwitchAdapter(port),
        new FakeGitHistoryAdapter(),
      );

      await expect(service.branches(ROOT)).resolves.toEqual(["main"]);
    },
  );

  function readingShell(early: string) {
    const answered = Promise.withResolvers<void>();
    let read = false;
    const shell: Pick<
      ShellEnvironmentService,
      "whenUsable" | "earlyEnvironment" | "agentEnvironment"
    > = {
      whenUsable: () => answered.promise,
      earlyEnvironment: () => (read ? null : { PATH: early }),
      agentEnvironment: (extra) => ({ PATH: "/fake/bin", ...extra }),
    };
    const service = new GitService(
      port,
      shell as ShellEnvironmentService,
      new FakeGitSwitchAdapter(port),
      new FakeGitHistoryAdapter(),
    );
    return {
      service,
      answer: () => {
        read = true;
        answered.resolve();
      },
    };
  }

  describe("while the login shell is still read", () => {
    const OLD_GIT = "/old/bin/git";

    it("reads a repo's refs and files with the git of the early environment, even once a command waits", async () => {
      const { service, answer } = readingShell("/fake/bin");
      const command = service.worktrees(ROOT);
      const reads = [
        service.head(ROOT),
        service.userName(ROOT, { early: true }),
        service.currentBranch(ROOT),
        service.baseRef(ROOT),
        service.refAt(ROOT, "refs/heads/main"),
        service.branchRefs(ROOT),
        service.mergeBase({ root: ROOT, from: "a", to: "b" }),
        service.remoteRefsFolder(ROOT),
        service.treeFile({
          root: ROOT,
          commit: "HEAD",
          path: "a",
          maxBytes: 1,
        }),
        service.treeFiles({
          root: ROOT,
          commit: "HEAD",
          folder: "a",
          keep: () => true,
          maxBytes: 1,
        }),
      ];

      await Promise.allSettled(reads);

      await expect(isPending(command)).resolves.toBe(true);
      answer();
      await command;
    });

    it.each([
      {
        what: "a fetch",
        call: (git: GitService) => git.fetch(ROOT, "origin"),
      },
      {
        what: "the user's name",
        call: (git: GitService) => git.userName(ROOT),
      },
      {
        what: "the changes a removal would lose",
        call: (git: GitService) => git.uncommitted({ worktree: ROOT }),
      },
      {
        what: "the worktrees",
        call: (git: GitService) => git.worktrees(ROOT),
      },
      {
        what: "a commit's hash",
        call: (git: GitService) =>
          git.commitOf({ root: ROOT, revision: "HEAD" }),
      },
      {
        what: "a repository to add",
        call: (git: GitService) => git.findRepository(ROOT),
      },
    ])("keeps $what waiting", async ({ call }) => {
      const { service, answer } = readingShell("/fake/bin");
      await service.head(ROOT);

      const waiting = call(service);

      await expect(isPending(waiting)).resolves.toBe(true);
      answer();
      await Promise.allSettled([waiting]);
    });

    it.each([
      { why: "none is found early", early: "/gone/bin", printed: FAKE_VERSION },
      {
        why: "the early one is too old",
        early: "/old/bin",
        printed: "git version 2.1",
      },
      { why: "the early one does not run", early: "/old/bin", printed: null },
    ])("waits for the shell's git when $why", async ({ early, printed }) => {
      port.executables.set(OLD_GIT, printed);
      const heads = vi.spyOn(port, "head");
      const { service, answer } = readingShell(early);

      const head = service.head(ROOT);

      await expect(isPending(head)).resolves.toBe(true);
      answer();
      await head;
      expect(heads.mock.calls.map(([{ git }]) => git)).toEqual([FAKE_GIT]);
    });

    it("waits when the early git is Apple's shim without the developer tools", async () => {
      port.executables.set(APPLE_SHIM, FAKE_VERSION);
      port.developerTools = false;
      const { service, answer } = readingShell("/usr/bin");

      const head = service.head(ROOT);

      await expect(isPending(head)).resolves.toBe(true);
      answer();
      await expect(head).resolves.toEqual(expect.any(String));
    });

    it("leaves the early git for the shell's as soon as it answers", async () => {
      port.executables.set(OLD_GIT, FAKE_VERSION);
      const heads = vi.spyOn(port, "head");
      const { service, answer } = readingShell("/old/bin");

      await service.head(ROOT);
      answer();
      await service.head(ROOT);

      expect(heads.mock.calls.map(([{ git }]) => git)).toEqual([
        OLD_GIT,
        FAKE_GIT,
      ]);
    });
  });
});
