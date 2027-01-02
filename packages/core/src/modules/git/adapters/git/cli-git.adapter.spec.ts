import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import { UntrackedLinesClient } from "@repo/core/modules/git/adapters/git/untracked-lines.client";
import type {
  RunInput,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const INHERITED = {
  PATH: "/usr/bin:/bin",
  HOME: "/Users/someone",
  GIT_DIR: "/elsewhere/.git",
  GIT_SSH_COMMAND: "ssh -i key",
};

const ROOT = "/work/repo";
const encoder = new TextEncoder();

function output(
  code: number | null,
  extra: Partial<RunOutput> & { printed?: string } = {},
): RunOutput {
  const { printed = "", ...rest } = extra;
  return {
    exit: { code, signal: null, error: null },
    output: encoder.encode(printed),
    stderr: encoder.encode(code === 0 ? "" : "fatal: no"),
    truncated: false,
    timedOut: false,
    ...rest,
  };
}

class RecordingProcesses {
  public readonly runs: RunInput[] = [];
  public answer: (input: RunInput) => RunOutput = () => output(0);

  public async run(input: RunInput): Promise<RunOutput> {
    this.runs.push(input);
    return this.answer(input);
  }
}

function adapterOn(
  processes: RecordingProcesses,
  needsDeveloperTools = true,
): CliGitAdapter {
  return new CliGitAdapter({
    processes,
    shell: {
      whenUsable: () => Promise.resolve(),
      earlyEnvironment: () => null,
      agentEnvironment: (extra) => ({ ...INHERITED, ...extra }),
    },
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools,
  });
}

async function readEveryWay(adapter: CliGitAdapter): Promise<void> {
  const repository = { git: "/usr/bin/git", root: ROOT };
  await adapter.version("/usr/bin/git");
  await adapter.findRepository({ git: "/usr/bin/git", folder: ROOT });
  await adapter.defaultBase(repository);
  await adapter.branches(repository);
  await adapter.worktrees(repository);
  await adapter.lockWorktree({ ...repository, path: "/w/fix", reason: "x" });
  await adapter.unlockWorktree({ ...repository, path: "/w/fix" });
  await adapter.branchPlace({ ...repository, branch: "ada/fix" });
}

describe("CliGitAdapter's internal mode", () => {
  let processes: RecordingProcesses;

  beforeEach(async () => {
    processes = new RecordingProcesses();
    await readEveryWay(adapterOn(processes));
  });

  it.each([
    ["no hook runs", "core.hooksPath=/dev/null"],
    ["no fsmonitor starts", "core.fsmonitor=false"],
    [
      "a bare repository is never found implicitly",
      "safe.bareRepository=explicit",
    ],
    ["no transport reaches the network", "protocol.allow=never"],
  ])("runs every read so that %s", (_why, setting) => {
    for (const run of processes.runs) {
      expect(run.args.slice(0, 8)).toContain(setting);
      expect(run.args[run.args.indexOf(setting) - 1]).toBe("-c");
    }
  });

  it.each([
    { why: "never prompts", name: "GIT_TERMINAL_PROMPT", value: "0" },
    {
      why: "takes no optional lock the user's own git would wait on",
      name: "GIT_OPTIONAL_LOCKS",
      value: "0",
    },
    { why: "reads git's messages in English", name: "LC_ALL", value: "C" },
  ])("runs every read so that git $why", ({ name, value }) => {
    for (const run of processes.runs) {
      expect(run.env[name]).toBe(value);
    }
  });

  it("drops every GIT_ variable the environment carries", () => {
    for (const run of processes.runs) {
      expect(run.env).not.toHaveProperty("GIT_DIR");
      expect(run.env).not.toHaveProperty("GIT_SSH_COMMAND");
      expect(run.env.PATH).toBe(INHERITED.PATH);
    }
  });

  it("runs each read with a deadline and a cap, larger for the list of worktrees nothing prunes, as a git process", () => {
    expect(processes.runs.length).toBeGreaterThan(4);
    for (const run of processes.runs) {
      expect(run).toMatchObject({
        owner: { kind: "git" },
        timeoutMs: 10_000,
        maxBytes: run.args.includes("list") ? 16 * 1024 * 1024 : 1024 * 1024,
      });
    }
  });
});

describe("CliGitAdapter's snapshot", () => {
  let top: string;
  let bed: Awaited<ReturnType<typeof bootRealProcessService>>;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-snapshot-")));
    bed = await bootRealProcessService();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await bed.close();
    await rm(top, { recursive: true, force: true });
  });

  async function repository(): Promise<{
    adapter: CliGitAdapter;
    logger: FakeLoggerAdapter;
    input: { git: string; root: string; parent: string; message: string };
    git: (...args: string[]) => string;
  }> {
    const logger = new FakeLoggerAdapter();
    const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: top };
    const adapter = new CliGitAdapter({
      processes: bed.service,
      shell: {
        whenUsable: () => Promise.resolve(),
        earlyEnvironment: () => null,
        agentEnvironment: (extra) => ({ ...env, ...extra }),
      },
      logger,
      needsDeveloperTools: false,
    });
    const git = (...args: string[]): string =>
      String(spawnSync("git", args, { cwd: top, env }).stdout).trim();
    git("init", "--quiet");
    const who = [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
    ];
    git(...who, "commit", "--quiet", "--allow-empty", "-m", "first");
    return {
      adapter,
      logger,
      input: {
        git: (await adapter.locate(env.PATH)) ?? "git",
        root: top,
        parent: git("rev-parse", "HEAD"),
        message: "snapshot",
      },
      git,
    };
  }

  function failed(command: string, stderr: string): unknown {
    return expect.objectContaining({
      level: "warn",
      message: "git could not snapshot a worktree",
      fields: expect.objectContaining({
        root: top,
        command,
        code: 128,
        timedOut: false,
        stderr: expect.stringContaining(stderr),
      }),
    });
  }

  it("says in the log which path git could not add, once until another one is at fault", async () => {
    const { adapter, logger, input, git } = await repository();
    mkdirSync(join(top, "scaffold"));
    git("init", "--quiet", "scaffold");
    const scaffold = failed("add", "'scaffold/' does not have a commit");

    await expect(adapter.snapshot(input)).resolves.toBeNull();
    await expect(adapter.snapshot(input)).resolves.toBeNull();

    expect(logger.entries).toEqual([scaffold]);

    mkdirSync(join(top, "another"));
    git("init", "--quiet", "another");
    await expect(adapter.snapshot(input)).resolves.toBeNull();

    expect(logger.entries).toEqual([
      scaffold,
      failed("add", "'another/' does not have a commit"),
    ]);
  });

  it("says in the log why git could not write the commit", async () => {
    const { adapter, logger, input } = await repository();
    const run = bed.service.run.bind(bed.service);
    vi.spyOn(bed.service, "run").mockImplementation((asked) =>
      asked.args.includes("commit-tree")
        ? Promise.resolve(output(128))
        : run(asked),
    );

    await expect(adapter.snapshot(input)).resolves.toBeNull();

    expect(logger.entries).toEqual([failed("commit-tree", "fatal: no")]);
  });

  it("says in the log that what was staged could not be kept", async () => {
    const { adapter, logger, input, git } = await repository();
    await writeFile(join(top, "staged.ts"), "staged\n");
    git("add", "staged.ts");
    const run = bed.service.run.bind(bed.service);
    vi.spyOn(bed.service, "run").mockImplementation((asked) =>
      asked.args.includes("snapshot: index")
        ? Promise.resolve(output(128))
        : run(asked),
    );

    await expect(
      adapter.snapshot({ ...input, fromIndex: true, staged: true }),
    ).resolves.not.toBeNull();

    expect(logger.entries).toEqual([failed("commit-tree", "fatal: no")]);
  });

  it("says in the log that the files of a folder could not be listed", async () => {
    const { adapter, logger, input } = await repository();
    const run = bed.service.run.bind(bed.service);
    vi.spyOn(bed.service, "run").mockImplementation((asked) =>
      asked.args.includes("ls-files")
        ? Promise.resolve(output(128))
        : run(asked),
    );

    await expect(
      adapter.snapshot({ ...input, folders: ["docs"] }),
    ).resolves.toBeNull();

    expect(logger.entries).toEqual([failed("ls-files", "fatal: no")]);
  });

  it("does not take a merge that could not be committed for a snapshot", async () => {
    const { adapter, logger, input } = await repository();

    await expect(
      adapter.commitTree({ ...input, tree: "0".repeat(40) }),
    ).resolves.toBeNull();

    expect(logger.entries).toEqual([]);
  });
});

describe("CliGitAdapter's restore", () => {
  it("restores the working tree only, from the commit given, past an option-looking path", async () => {
    const processes = new RecordingProcesses();
    const adapter = adapterOn(processes);

    await adapter.restoreFiles({
      git: "/usr/bin/git",
      root: ROOT,
      commit: "abc123",
      paths: ["-x.sh", ".verdikt/flows/ship.yml"],
    });

    expect(processes.runs.at(-1)?.args).toEqual(
      expect.arrayContaining([
        "restore",
        "--source=abc123",
        "--worktree",
        "--",
        ":(literal)-x.sh",
        ":(literal).verdikt/flows/ship.yml",
      ]),
    );
  });
});

describe("CliGitAdapter's user mode", () => {
  it("adds a worktree and reads user.name with the user's own environment, hooks and filters", async () => {
    const processes = new RecordingProcesses();
    const adapter = adapterOn(processes);

    await adapter.userName({ git: "/usr/bin/git", root: ROOT });
    await adapter.addWorktree({
      git: "/usr/bin/git",
      root: ROOT,
      path: "/w/fix",
      branch: "ada/fix",
      base: "main",
      lockReason: "verdikt:7",
      create: true,
      force: false,
    });

    expect(processes.runs.map((run) => run.args)).toEqual([
      ["config", "--get", "user.name"],
      [
        "worktree",
        "add",
        "--no-track",
        "--lock",
        "--reason",
        "verdikt:7",
        "-b",
        "ada/fix",
        "/w/fix",
        "main",
      ],
    ]);
    for (const run of processes.runs) {
      expect(run.env).toMatchObject({
        GIT_SSH_COMMAND: "ssh -i key",
        LANGUAGE: "C",
      });
      expect(run.env).not.toHaveProperty("LC_ALL");
      expect(run.env).not.toHaveProperty("GIT_CONFIG_NOSYSTEM");
    }
    expect(processes.runs.map((run) => run.timeoutMs)).toEqual([
      10_000, 120_000,
    ]);
  });

  it("leaves a fetch longer than a new worktree waits for it, so that a late one ends behind", async () => {
    const processes = new RecordingProcesses();

    await adapterOn(processes).fetch({
      git: "/usr/bin/git",
      root: ROOT,
      remote: "origin",
    });

    expect(processes.runs.map((run) => run.timeoutMs)).toEqual([120_000]);
  });

  it("says a worktree add that ran out of time timed out", async () => {
    const processes = new RecordingProcesses();
    processes.answer = (input) =>
      input.args.includes("add") ? output(null, { timedOut: true }) : output(0);

    await expect(
      adapterOn(processes).addWorktree({
        git: "/usr/bin/git",
        root: ROOT,
        path: "/w/slow",
        branch: "ada/slow",
        base: "main",
        lockReason: "verdikt:7",
        create: true,
        force: false,
      }),
    ).resolves.toBe("timed-out");
  });
});

describe("CliGitAdapter's worktree commands", () => {
  const repository = { git: "/usr/bin/git", root: ROOT };

  it("never asks git to prune", async () => {
    const processes = new RecordingProcesses();
    const adapter = adapterOn(processes);

    await readEveryWay(adapter);
    await adapter.userName(repository);
    await adapter.addWorktree({
      ...repository,
      path: "/w/fix",
      branch: "ada/fix",
      base: "main",
      lockReason: "verdikt:7",
      create: true,
      force: false,
    });
    await adapter.removeWorktree({
      ...repository,
      path: "/w/fix",
      force: true,
    });

    const words = processes.runs.flatMap((run) => run.args);
    expect(words).toContain("remove");
    expect(words.filter((word) => word.includes("prune"))).toEqual([]);
  });

  it("removes in internal mode, with five minutes and every filter emptied", async () => {
    const processes = new RecordingProcesses();
    processes.answer = (input) =>
      input.args.includes("config")
        ? output(0, { printed: "filter.lfs.clean\0filter.lfs.smudge\0" })
        : output(0);

    await expect(
      adapterOn(processes).removeWorktree({
        ...repository,
        path: "/w/fix",
        force: false,
      }),
    ).resolves.toBe("removed");

    const [filters, removal] = processes.runs;
    expect(filters?.args.slice(8)).toEqual([
      "config",
      "-z",
      "--name-only",
      "--get-regexp",
      "^filter\\.",
    ]);
    expect(removal?.args.slice(0, 8)).toContain("core.hooksPath=/dev/null");
    expect(removal?.args.slice(8)).toEqual([
      "-c",
      "filter.lfs.clean=",
      "-c",
      "filter.lfs.smudge=",
      "-c",
      "filter.lfs.process=",
      "-c",
      "filter.lfs.required=false",
      "worktree",
      "remove",
      "/w/fix",
    ]);
    expect(removal).toMatchObject({
      owner: { kind: "git" },
      timeoutMs: 300_000,
      env: { LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
    });
    expect(removal?.env).not.toHaveProperty("GIT_DIR");
  });

  it("forces only once when asked, and adds nothing when the repository has no filter", async () => {
    const processes = new RecordingProcesses();
    processes.answer = (input) =>
      input.args.includes("config") ? output(1) : output(0);

    await adapterOn(processes).removeWorktree({
      ...repository,
      path: "/w/fix",
      force: true,
    });

    expect(processes.runs[1]?.args.slice(8)).toEqual([
      "worktree",
      "remove",
      "--force",
      "/w/fix",
    ]);
  });

  it("takes away the half checkout of a detached worktree whose add ran out of time, but never a folder that was there before", async () => {
    const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-add-")));
    const path = join(top, "lane");
    const processes = new RecordingProcesses();
    processes.answer = (input) => {
      if (input.args.includes("add")) {
        mkdirSync(path, { recursive: true });
        return output(null, { timedOut: true });
      }
      return input.args.includes("list")
        ? output(0, { printed: `worktree ${path}\0HEAD ${"0".repeat(40)}\0\0` })
        : output(0);
    };
    const add = () =>
      adapterOn(processes).addDetachedWorktree({
        ...repository,
        path,
        commit: "HEAD",
      });
    const removals = () =>
      processes.runs.filter(({ args }) => args.includes("remove")).length;

    await expect(add()).resolves.toBe(false);
    const after = removals();
    await expect(add()).resolves.toBe(false);
    await rm(top, { recursive: true, force: true });

    expect(after).toBe(1);
    expect(removals()).toBe(1);
  });

  it("says a removal that ran out of time timed out", async () => {
    const processes = new RecordingProcesses();
    processes.answer = (input) =>
      input.args.includes("remove")
        ? output(null, { timedOut: true })
        : output(1);

    await expect(
      adapterOn(processes).removeWorktree({
        ...repository,
        path: "/w/slow",
        force: false,
      }),
    ).resolves.toBe("timed-out");
  });

  it("says why git refused a removal", async () => {
    const processes = new RecordingProcesses();
    processes.answer = (input) =>
      input.args.includes("remove")
        ? output(128, {
            stderr: encoder.encode(
              "fatal: '/w/fix' contains modified or untracked files, use --force to delete it",
            ),
          })
        : output(1);

    await expect(
      adapterOn(processes).removeWorktree({
        ...repository,
        path: "/w/fix",
        force: false,
      }),
    ).resolves.toBe("dirty");
  });

  it("removes nothing when it cannot read the repository's filters", async () => {
    const processes = new RecordingProcesses();
    processes.answer = () => output(128);

    await expect(
      adapterOn(processes).removeWorktree({
        ...repository,
        path: "/w/fix",
        force: true,
      }),
    ).rejects.toThrow("filters");
    expect(processes.runs).toHaveLength(1);
  });

  it("says nothing of the worktrees when the list is cut or git fails", async () => {
    const processes = new RecordingProcesses();
    const adapter = adapterOn(processes);
    const listed = "worktree /work/repo\0HEAD 1111\0branch refs/heads/main\0\0";

    processes.answer = () => output(0, { printed: listed, truncated: true });
    await expect(adapter.worktrees(repository)).resolves.toBeNull();
    processes.answer = () => output(128);
    await expect(adapter.worktrees(repository)).resolves.toBeNull();
    processes.answer = () => output(0, { printed: listed });
    await expect(adapter.worktrees(repository)).resolves.toEqual([
      {
        path: "/work/repo",
        branch: "main",
        head: "1111",
        main: true,
        locked: null,
        prunable: false,
      },
    ]);
  });

  it("says whether git locked and unlocked a worktree", async () => {
    const processes = new RecordingProcesses();
    const adapter = adapterOn(processes);

    processes.answer = () => output(128);
    await expect(
      adapter.lockWorktree({ ...repository, path: "/w/fix", reason: "x" }),
    ).resolves.toBe(false);
    await expect(
      adapter.unlockWorktree({ ...repository, path: "/w/fix" }),
    ).resolves.toBe(false);
    expect(processes.runs.map((run) => run.args.slice(8))).toEqual([
      ["worktree", "lock", "--reason", "x", "/w/fix"],
      ["worktree", "unlock", "/w/fix"],
    ]);
  });
});

describe("CliGitAdapter's worktree add", () => {
  const added = {
    git: "/usr/bin/git",
    root: ROOT,
    path: "/w/fix",
    branch: "ada/fix",
    base: "main",
    lockReason: "verdikt:7",
  };

  it("checks out an existing branch without creating one, and forces over a stale entry only when asked", async () => {
    const processes = new RecordingProcesses();
    const adapter = adapterOn(processes);

    await adapter.addWorktree({ ...added, create: false, force: true });
    await adapter.addWorktree({ ...added, create: true, force: true });
    await adapter.addWorktree({ ...added, create: false, force: false });

    expect(processes.runs.map((run) => run.args)).toEqual([
      [
        "worktree",
        "add",
        "--lock",
        "--reason",
        "verdikt:7",
        "-f",
        "/w/fix",
        "ada/fix",
      ],
      [
        "worktree",
        "add",
        "--no-track",
        "--lock",
        "--reason",
        "verdikt:7",
        "-f",
        "-b",
        "ada/fix",
        "/w/fix",
        "main",
      ],
      [
        "worktree",
        "add",
        "--lock",
        "--reason",
        "verdikt:7",
        "/w/fix",
        "ada/fix",
      ],
    ]);
    for (const run of processes.runs) {
      expect(run).toMatchObject({ timeoutMs: 120_000, env: { LANGUAGE: "C" } });
    }
  });
});

describe("CliGitAdapter's uncommitted files", () => {
  const worktree = "/w/fix";
  const changed = "1 .M N... 100644 100644 100644 1111 2222 src/app.ts\0";

  afterEach(() => {
    vi.useRealTimers();
  });

  function answering(
    processes: RecordingProcesses,
    answers: { status?: RunOutput; diff?: RunOutput; filters?: RunOutput },
  ): void {
    processes.answer = (input) => {
      if (input.args.includes("config")) {
        return answers.filters ?? output(0, { printed: "filter.lfs.clean\0" });
      }
      if (input.args.includes("status")) {
        return answers.status ?? output(0, { printed: changed });
      }
      return answers.diff ?? output(0, { printed: "3\t1\tsrc/app.ts\0" });
    };
  }

  it("reads status and diff in internal mode, in the worktree, with every filter emptied", async () => {
    const processes = new RecordingProcesses();
    answering(processes, {});

    await expect(
      adapterOn(processes).uncommitted({ git: "/usr/bin/git", worktree }),
    ).resolves.toEqual({
      kind: "listed",
      files: [{ path: "src/app.ts", status: "modified", added: 3, removed: 1 }],
      total: 1,
    });

    const emptied = [
      "-c",
      "filter.lfs.clean=",
      "-c",
      "filter.lfs.smudge=",
      "-c",
      "filter.lfs.process=",
      "-c",
      "filter.lfs.required=false",
    ];
    const [, status, diff] = processes.runs;
    expect(status?.args.slice(8)).toEqual([
      ...emptied,
      "status",
      "--porcelain=v2",
      "-z",
      "--no-renames",
      "--untracked-files=all",
      "--ignore-submodules=none",
    ]);
    expect(diff?.args.slice(8)).toEqual([
      ...emptied,
      "diff",
      "--numstat",
      "-z",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
      "HEAD",
    ]);
    for (const run of processes.runs) {
      expect(run.args.slice(0, 8)).toContain("core.hooksPath=/dev/null");
      expect(run).toMatchObject({
        cwd: worktree,
        env: { LC_ALL: "C", GIT_OPTIONAL_LOCKS: "0" },
      });
      expect(run.env).not.toHaveProperty("GIT_DIR");
    }
    expect(status?.maxBytes).toBe(8 * 1024 * 1024);
  });

  it("gives each step only the time left of one shared deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    const processes = new RecordingProcesses();
    answering(processes, {});
    const answer = processes.answer;
    processes.answer = (input) => {
      vi.setSystemTime(Date.now() + 1500);
      return answer(input);
    };

    await adapterOn(processes).uncommitted({
      git: "/usr/bin/git",
      worktree,
      timeoutMs: 4000,
    });

    expect(processes.runs.map((run) => run.timeoutMs)).toEqual([
      4000, 2500, 1000,
    ]);
  });

  it("says timed-out when status runs out of time, without running the diff", async () => {
    const processes = new RecordingProcesses();
    answering(processes, { status: output(null, { timedOut: true }) });

    await expect(
      adapterOn(processes).uncommitted({ git: "/usr/bin/git", worktree }),
    ).resolves.toEqual({ kind: "timed-out" });
    expect(processes.runs).toHaveLength(2);
  });

  it.each([
    {
      why: "the status is cut",
      answers: { status: output(0, { printed: changed, truncated: true }) },
    },
    { why: "status fails", answers: { status: output(128) } },
    { why: "the filters cannot be read", answers: { filters: output(128) } },
  ])("says unreadable when $why", async ({ answers }) => {
    const processes = new RecordingProcesses();
    answering(processes, answers);

    await expect(
      adapterOn(processes).uncommitted({ git: "/usr/bin/git", worktree }),
    ).resolves.toEqual({ kind: "unreadable" });
  });

  it("still lists the files without their counts when the diff fails", async () => {
    const processes = new RecordingProcesses();
    answering(processes, { diff: output(128) });

    await expect(
      adapterOn(processes).uncommitted({ git: "/usr/bin/git", worktree }),
    ).resolves.toEqual({
      kind: "listed",
      files: [
        { path: "src/app.ts", status: "modified", added: null, removed: null },
      ],
      total: 1,
    });
  });

  it("says timed-out when the diff runs out of time", async () => {
    const processes = new RecordingProcesses();
    answering(processes, { diff: output(null, { timedOut: true }) });

    await expect(
      adapterOn(processes).uncommitted({ git: "/usr/bin/git", worktree }),
    ).resolves.toEqual({ kind: "timed-out" });
  });

  it.each([
    { spentAfter: "config", runs: 1 },
    { spentAfter: "status", runs: 2 },
  ])(
    "says timed-out without running the next step once the $spentAfter read spent the deadline",
    async ({ spentAfter, runs }) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(0);
      const processes = new RecordingProcesses();
      answering(processes, {});
      const answer = processes.answer;
      processes.answer = (input) => {
        if (input.args.includes(spentAfter)) {
          vi.setSystemTime(5000);
        }
        return answer(input);
      };

      await expect(
        adapterOn(processes).uncommitted({ git: "/usr/bin/git", worktree }),
      ).resolves.toEqual({ kind: "timed-out" });
      expect(processes.runs).toHaveLength(runs);
    },
  );

  it("gives up counting the lines of untracked files once the deadline is spent", async () => {
    const processes = new RecordingProcesses();
    answering(processes, {
      status: output(0, { printed: `${changed}? notes.md\0` }),
    });
    const count = vi
      .spyOn(UntrackedLinesClient.prototype, "count")
      .mockReturnValue(new Promise<number | null>(() => undefined));

    try {
      await expect(
        adapterOn(processes).uncommitted({
          git: "/usr/bin/git",
          worktree,
          timeoutMs: 50,
        }),
      ).resolves.toEqual({
        kind: "listed",
        files: [
          { path: "src/app.ts", status: "modified", added: 3, removed: 1 },
          { path: "notes.md", status: "untracked", added: null, removed: null },
        ],
        total: 2,
      });
    } finally {
      count.mockRestore();
    }
  });
});

describe("CliGitAdapter's branch place", () => {
  const repository = { git: "/usr/bin/git", root: ROOT };

  it("asks for the branch among the local branches and on every remote", async () => {
    const processes = new RecordingProcesses();
    processes.answer = (input) =>
      input.args.includes("remote")
        ? output(0, { printed: "origin\nfork\n" })
        : output(0, { printed: "refs/remotes/fork/ada/fix\n" });

    await expect(
      adapterOn(processes).branchPlace({ ...repository, branch: "ada/fix" }),
    ).resolves.toBe("remote");
    expect(processes.runs.map((run) => run.args.slice(8))).toEqual([
      ["remote"],
      [
        "for-each-ref",
        "--format=%(refname)",
        "refs/heads/ada/fix",
        "refs/remotes/origin/ada/fix",
        "refs/remotes/fork/ada/fix",
      ],
    ]);
  });

  it("throws when git cannot say where the branch is", async () => {
    const processes = new RecordingProcesses();
    processes.answer = () => output(128);

    await expect(
      adapterOn(processes).branchPlace({ ...repository, branch: "ada/fix" }),
    ).rejects.toThrow("branch");
  });
});

describe("CliGitAdapter's failures", () => {
  it("says unknown when worktree add fails and nothing in the repository explains why", async () => {
    const root = tmpdir();
    const processes = new RecordingProcesses();
    processes.answer = (input) => {
      if (input.args.includes("add")) {
        return output(128);
      }
      if (input.args.includes("--git-common-dir")) {
        return output(0, { printed: `${root}/.git\n${root}` });
      }
      return output(0);
    };

    await expect(
      adapterOn(processes).addWorktree({
        git: "/usr/bin/git",
        root,
        path: join(root, "verdikt-never-created", "fix"),
        branch: "ada/fix",
        base: "main",
        lockReason: "verdikt:7",
        create: true,
        force: false,
      }),
    ).resolves.toBe("unknown");
  });
});

describe("CliGitAdapter's failed add over an entry", () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-add-")));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function failingAddOver(path: string): RecordingProcesses {
    const processes = new RecordingProcesses();
    processes.answer = (input) => {
      if (input.args.includes("add")) {
        return output(128);
      }
      if (input.args.includes("list")) {
        return output(0, {
          printed: `worktree ${root}\0HEAD 1111\0branch refs/heads/main\0\0worktree ${path}\0HEAD 2222\0branch refs/heads/ada/fix\0\0`,
        });
      }
      if (input.args.includes("--git-common-dir")) {
        return output(0, { printed: `${root}/.git\n${root}` });
      }
      return output(0);
    };
    return processes;
  }

  it.each([
    { force: false, answer: null },
    { force: true, answer: "path-taken" },
  ])(
    "takes a listed folder for a checkout only when no entry was there before (force: $force)",
    async ({ force, answer }) => {
      const path = join(root, "fix");
      await mkdir(path);

      await expect(
        adapterOn(failingAddOver(path)).addWorktree({
          git: "/usr/bin/git",
          root,
          path,
          branch: "ada/fix",
          base: "ada/fix",
          lockReason: "verdikt:7",
          create: false,
          force,
        }),
      ).resolves.toBe(answer);
    },
  );
});

describe("CliGitAdapter's detached worktree add, while another git writes the entry of its own worktree", () => {
  let top: string;
  let bed: Awaited<ReturnType<typeof bootRealProcessService>>;

  beforeEach(async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-crossed-")));
    bed = await bootRealProcessService();
  });

  afterEach(async () => {
    await bed.close();
    await rm(top, { recursive: true, force: true });
  });

  async function addCrossed({ entryEndsAfter }: { entryEndsAfter: number }) {
    const root = join(top, "repo");
    const env = {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: top,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    };
    execFileSync("git", ["init", "--quiet", root], { env });
    execFileSync("git", ["commit", "--quiet", "--allow-empty", "-m", "first"], {
      cwd: root,
      env,
    });
    const entry = join(root, ".git", "worktrees", "other");
    await mkdir(entry, { recursive: true });
    await writeFile(join(entry, "gitdir"), `${join(top, "other")}/.git\n`);
    await writeFile(join(entry, "commondir"), "");
    const adds: RunOutput[] = [];
    const adapter = new CliGitAdapter({
      processes: {
        run: async (input) => {
          const ran = await bed.service.run(input);
          if (input.args.includes("add")) {
            adds.push(ran);
            if (adds.length === entryEndsAfter) {
              await writeFile(join(entry, "commondir"), "../..\n");
            }
          }
          return ran;
        },
      },
      shell: {
        whenUsable: () => Promise.resolve(),
        earlyEnvironment: () => null,
        agentEnvironment: (extra) => ({ ...env, ...extra }),
      },
      logger: new FakeLoggerAdapter(),
      needsDeveloperTools: false,
    });
    const git = (await adapter.locate(env.PATH)) ?? "git";
    const path = join(top, "lane");
    const added = await adapter.addDetachedWorktree({
      git,
      root,
      path,
      commit: "HEAD",
    });
    return { added, codes: adds.map(({ exit }) => exit.code) };
  }

  it("adds again once git could read the other entry", async () => {
    await expect(addCrossed({ entryEndsAfter: 1 })).resolves.toEqual({
      added: true,
      codes: [128, 0],
    });
  });

  it("gives up after four tries on an entry that stays half written", async () => {
    await expect(addCrossed({ entryEndsAfter: 9 })).resolves.toEqual({
      added: false,
      codes: [128, 128, 128, 128],
    });
  });
});

describe("CliGitAdapter's developer tools", () => {
  it("asks xcode-select, without git's settings, and believes its exit code", async () => {
    const processes = new RecordingProcesses();
    const adapter = adapterOn(processes);

    processes.answer = () =>
      output(0, { printed: "/Library/Developer/CommandLineTools" });
    await expect(adapter.developerToolsInstalled()).resolves.toBe(true);
    processes.answer = () => output(2);
    await expect(adapter.developerToolsInstalled()).resolves.toBe(false);

    expect(processes.runs.map(({ command, args }) => [command, args])).toEqual([
      ["/usr/bin/xcode-select", ["-p"]],
      ["/usr/bin/xcode-select", ["-p"]],
    ]);
  });

  it("says yes without asking anything where the platform needs no developer tools, as Linux, where no shim stands at /usr/bin/git", async () => {
    const processes = new RecordingProcesses();
    const adapter = adapterOn(processes, false);

    await expect(adapter.developerToolsInstalled()).resolves.toBe(true);
    expect(processes.runs).toEqual([]);
  });

  it("says no when the command cannot run at all", async () => {
    const adapter = new CliGitAdapter({
      processes: { run: () => Promise.reject(new Error("ENOENT")) },
      shell: {
        whenUsable: () => Promise.resolve(),
        earlyEnvironment: () => null,
        agentEnvironment: (extra) => extra,
      },
      logger: new FakeLoggerAdapter(),
      needsDeveloperTools: true,
    });

    await expect(adapter.developerToolsInstalled()).resolves.toBe(false);
    await expect(adapter.version("/missing/git")).resolves.toBeNull();
  });
});

function unlaunchable(): { adapter: CliGitAdapter; runs: RunInput[] } {
  const runs: RunInput[] = [];
  const adapter = new CliGitAdapter({
    processes: {
      run: (input) => {
        runs.push(input);
        return Promise.reject(new Error("spawn EACCES"));
      },
    },
    shell: {
      whenUsable: () => Promise.resolve(),
      earlyEnvironment: () => null,
      agentEnvironment: (extra) => extra,
    },
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools: false,
  });
  return { adapter, runs };
}

describe("CliGitAdapter when git cannot be launched", () => {
  const repository = { git: "/usr/bin/git", root: ROOT };

  it.each([
    {
      read: "findRepository",
      call: (adapter: CliGitAdapter) =>
        adapter.findRepository({ git: "/usr/bin/git", folder: ROOT }),
    },
    {
      read: "userName",
      call: (adapter: CliGitAdapter) => adapter.userName(repository),
    },
    {
      read: "defaultBase",
      call: (adapter: CliGitAdapter) => adapter.defaultBase(repository),
    },
    {
      read: "branches",
      call: (adapter: CliGitAdapter) => adapter.branches(repository),
    },
    {
      read: "worktrees",
      call: (adapter: CliGitAdapter) => adapter.worktrees(repository),
    },
    {
      read: "removeWorktree",
      call: (adapter: CliGitAdapter) =>
        adapter.removeWorktree({ ...repository, path: "/w/fix", force: true }),
    },
  ])(
    "throws from $read instead of answering as if the repository said so",
    async ({ call }) => {
      await expect(call(unlaunchable().adapter)).rejects.toThrow(
        "spawn EACCES",
      );
    },
  );

  it("says unknown for a worktree add, and asks the repository nothing more", async () => {
    const { adapter, runs } = unlaunchable();

    await expect(
      adapter.addWorktree({
        ...repository,
        path: "/w/fix",
        branch: "ada/fix",
        base: "main",
        lockReason: "verdikt:7",
        create: true,
        force: false,
      }),
    ).resolves.toBe("unknown");
    expect(runs).toHaveLength(1);
  });
});

describe("CliGitAdapter against an inherited GIT_DIR", () => {
  let top: string;
  let close: () => Promise<void>;

  afterEach(async () => {
    await close();
    await rm(top, { recursive: true, force: true });
  });

  it("finds no repository in a plain folder even when the environment points git at another one", async () => {
    top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-git-env-")));
    const other = join(top, "other");
    const plain = join(top, "plain");
    await mkdir(other);
    await mkdir(plain);
    spawnSync("git", ["init", "--quiet", other]);
    const bed = await bootRealProcessService();
    close = bed.close;
    const adapter = new CliGitAdapter({
      processes: bed.service,
      shell: {
        whenUsable: () => Promise.resolve(),
        earlyEnvironment: () => null,
        agentEnvironment: (extra) => ({
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          HOME: top,
          GIT_DIR: join(other, ".git"),
          GIT_WORK_TREE: other,
          ...extra,
        }),
      },
      logger: new FakeLoggerAdapter(),
      needsDeveloperTools: false,
    });
    const git = (await adapter.locate(process.env.PATH ?? "")) ?? "git";

    await expect(
      adapter.findRepository({ git, folder: plain }),
    ).resolves.toBeNull();
  });
});

class FolderGone extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.PROCESS_CWD_INVALID;
}

describe("CliGitAdapter while the login shell is still read", () => {
  const EARLY = { PATH: "/early/bin", GIT_DIR: "/elsewhere" };
  const SETTLED = { PATH: "/shell/bin", FROM_SHELL: "yes" };
  const repository = { git: "/early/bin/git", root: ROOT };

  function reading(answer: (input: RunInput) => RunOutput): {
    adapter: CliGitAdapter;
    processes: RecordingProcesses;
    settle: () => void;
  } {
    const processes = new RecordingProcesses();
    processes.answer = answer;
    const usable = Promise.withResolvers<void>();
    let settled = false;
    const adapter = new CliGitAdapter({
      processes,
      shell: {
        whenUsable: () => usable.promise,
        earlyEnvironment: () => (settled ? null : EARLY),
        agentEnvironment: (extra) => ({ ...SETTLED, ...extra }),
      },
      logger: new FakeLoggerAdapter(),
      needsDeveloperTools: false,
    });
    return {
      adapter,
      processes,
      settle: () => {
        settled = true;
        usable.resolve();
      },
    };
  }

  it("runs a read at once, with the guards of every internal command", async () => {
    const { adapter, processes } = reading(() =>
      output(0, { printed: "abc\n" }),
    );

    await expect(adapter.head(repository)).resolves.toBe("abc");

    expect(processes.runs).toHaveLength(1);
    expect(processes.runs[0]).toMatchObject({
      beforeShell: true,
      env: { PATH: "/early/bin", GIT_TERMINAL_PROMPT: "0" },
    });
    expect(processes.runs[0]?.env.GIT_DIR).toBeUndefined();
    expect(processes.runs[0]?.args).toContain("core.hooksPath=/dev/null");
  });

  it("reads the user's name early only when asked, with the user's own git config", async () => {
    const { adapter, processes, settle } = reading(() =>
      output(0, { printed: "Ada\n" }),
    );

    await expect(
      adapter.userName({ ...repository, early: true }),
    ).resolves.toBe("Ada");
    expect(processes.runs[0]).toMatchObject({ beforeShell: true, env: EARLY });
    const waiting = adapter.userName(repository);
    await new Promise((resolve) => setImmediate(resolve));
    expect(processes.runs).toHaveLength(1);
    settle();
    await waiting;

    expect(processes.runs[1]?.env.FROM_SHELL).toBe("yes");
  });

  it("takes git's plain no for an answer", async () => {
    const { adapter, processes } = reading(() => output(1));

    await expect(adapter.head(repository)).resolves.toBeNull();

    expect(processes.runs).toHaveLength(1);
  });

  it("does not ask again in a folder that is gone", async () => {
    const { adapter, processes } = reading(() => {
      throw new FolderGone("no such folder");
    });

    await expect(adapter.head(repository)).rejects.toThrow("no such folder");

    expect(processes.runs).toHaveLength(1);
  });

  it.each([
    { failure: "a fatal error", failed: () => output(128) },
    {
      failure: "a read out of time",
      failed: () => output(0, { timedOut: true }),
    },
    {
      failure: "a git that does not start",
      failed: (): RunOutput => {
        throw new Error("ENOENT");
      },
    },
  ])("asks again with the shell's environment after $failure", async (at) => {
    const { adapter, processes, settle } = reading((input) =>
      input.beforeShell === true
        ? at.failed()
        : output(0, { printed: "abc\n" }),
    );

    const head = adapter.head(repository);
    await vi.waitFor(() => expect(processes.runs).toHaveLength(1));
    settle();

    await expect(head).resolves.toBe("abc");
    expect(processes.runs[1]?.env.FROM_SHELL).toBe("yes");
    expect(processes.runs[1]?.beforeShell).toBeUndefined();
  });

  it.each([
    {
      command: "a fetch",
      call: (adapter: CliGitAdapter) =>
        adapter.fetch({ ...repository, remote: "origin" }),
    },
    {
      command: "a new worktree",
      call: (adapter: CliGitAdapter) =>
        adapter.addWorktree({
          ...repository,
          path: "/w/fix",
          branch: "ada/fix",
          base: "main",
          lockReason: "x",
          create: true,
          force: false,
        }),
    },
    {
      command: "a ref",
      call: (adapter: CliGitAdapter) =>
        adapter.setRef({ ...repository, ref: "refs/x", commit: "abc" }),
    },
  ])("runs $command only with the shell's environment", async ({ call }) => {
    const { adapter, processes, settle } = reading(() => output(0));

    const running = call(adapter);
    await new Promise((resolve) => setImmediate(resolve));
    expect(processes.runs).toEqual([]);
    settle();
    await running;

    expect(processes.runs[0]?.env.FROM_SHELL).toBe("yes");
  });
});
