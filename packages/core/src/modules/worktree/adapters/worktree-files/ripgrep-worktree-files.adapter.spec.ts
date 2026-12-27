import type {
  RunInput,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import { RipgrepWorktreeFilesAdapter } from "@repo/core/modules/worktree/adapters/worktree-files/ripgrep-worktree-files.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it } from "vitest";

const RG = "/bundle/rg";
const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const WORKTREE = "/work/platform/fix-the-login";
const TASK_FOLDER = ".verdikt/tasks/fix-the-login";
const MAX_BYTES = 8 * 1024 * 1024;
const AGENT_ENV = { HOME: "/Users/ada", XDG_CONFIG_HOME: "/Users/ada/.config" };

const encoder = new TextEncoder();

interface Canned {
  code?: number | null;
  output?: Uint8Array | string;
  stderr?: string;
  timedOut?: boolean;
}

function ran(canned: Canned): RunOutput {
  const output =
    typeof canned.output === "string" || canned.output === undefined
      ? encoder.encode(canned.output ?? "")
      : canned.output;
  return {
    exit: {
      code: canned.code === undefined ? 0 : canned.code,
      signal: null,
      error: null,
    },
    output,
    stderr: encoder.encode(canned.stderr ?? ""),
    truncated: false,
    timedOut: canned.timedOut ?? false,
  };
}

class ReadyShell {
  public usable = false;

  public whenUsable(): Promise<void> {
    this.usable = true;
    return Promise.resolve();
  }

  public agentEnvironment(
    extra: Record<string, string>,
  ): Record<string, string> {
    return this.usable ? { ...AGENT_ENV, ...extra } : {};
  }
}

class RecordingProcesses {
  public readonly runs: RunInput[] = [];
  public rest: Canned | Error = { output: "" };
  public taskFolder: Canned | Error = { code: 2 };

  public run(input: RunInput): Promise<RunOutput> {
    this.runs.push(input);
    const canned = input.args.includes("--no-ignore")
      ? this.taskFolder
      : this.rest;
    return canned instanceof Error
      ? Promise.reject(canned)
      : Promise.resolve(ran(canned));
  }
}

describe("RipgrepWorktreeFilesAdapter", () => {
  let processes: RecordingProcesses;
  let logger: FakeLoggerAdapter;
  let adapter: RipgrepWorktreeFilesAdapter;

  function list(
    maxFiles = 50_000,
  ): ReturnType<RipgrepWorktreeFilesAdapter["list"]> {
    return adapter.list({
      id: TASK_ID,
      worktree: WORKTREE,
      slug: "fix-the-login",
      maxFiles,
    });
  }

  beforeEach(() => {
    processes = new RecordingProcesses();
    logger = new FakeLoggerAdapter();
    adapter = new RipgrepWorktreeFilesAdapter({
      processes,
      shell: new ReadyShell(),
      logger,
      ripgrep: { path: () => Promise.resolve(RG) },
    });
  });

  it("runs ripgrep twice from the worktree in the agent environment, owned by the task's file list, bounded in time and output", async () => {
    await list();

    expect(processes.runs).toEqual([
      {
        owner: { kind: "worktree-files", id: TASK_ID },
        command: RG,
        args: [
          "--files",
          "--null",
          "--hidden",
          "--no-config",
          "--sort",
          "path",
          "--glob",
          "!**/.git/",
        ],
        cwd: WORKTREE,
        env: AGENT_ENV,
        timeoutMs: 15_000,
        maxBytes: MAX_BYTES,
      },
      {
        owner: { kind: "worktree-files", id: TASK_ID },
        command: RG,
        args: [
          "--files",
          "--null",
          "--hidden",
          "--no-config",
          "--sort",
          "path",
          "--glob",
          "!**/.git/",
          "--no-ignore",
          "--",
          TASK_FOLDER,
        ],
        cwd: WORKTREE,
        env: AGENT_ENV,
        timeoutMs: 15_000,
        maxBytes: MAX_BYTES,
      },
    ]);
  });

  it("merges both sorted lists in ripgrep's order, each path once", async () => {
    processes.rest = {
      output: `.gitignore\0${TASK_FOLDER}/task.md\0README.md\0src/a.ts\0`,
    };
    processes.taskFolder = {
      output: `${TASK_FOLDER}/notes/ignored.md\0${TASK_FOLDER}/plan.md\0${TASK_FOLDER}/task.md\0`,
    };

    await expect(list()).resolves.toEqual({
      files: [
        ".gitignore",
        `${TASK_FOLDER}/notes/ignored.md`,
        `${TASK_FOLDER}/plan.md`,
        `${TASK_FOLDER}/task.md`,
        "README.md",
        "src/a.ts",
      ],
      truncated: false,
    });
  });

  it("keeps the first paths once the bound is reached and says the list is cut, git files left out", async () => {
    processes.rest = { output: ".git\0a.ts\0b.ts\0c.ts\0" };

    await expect(list(2)).resolves.toEqual({
      files: ["a.ts", "b.ts"],
      truncated: true,
    });
  });

  it("does not say a list that just fills the bound is cut", async () => {
    processes.rest = { output: "a.ts\0b.ts\0.git\0" };

    await expect(list(2)).resolves.toEqual({
      files: ["a.ts", "b.ts"],
      truncated: false,
    });
  });

  it("keeps what ripgrep listed when it also met an error, and logs the error", async () => {
    processes.rest = {
      code: 2,
      output: "src/a.ts\0",
      stderr: "permission denied",
    };

    await expect(list()).resolves.toEqual({
      files: ["src/a.ts"],
      truncated: false,
    });
    expect(logger.messages("warn")).toContain(
      "ripgrep listed the files with errors",
    );
  });

  it.each([
    ["failed without listing anything", { code: 2 }],
    ["ran out of time", { output: "src/a.ts\0", timedOut: true }],
    ["was stopped by a signal", { code: null, output: "src/a.ts\0" }],
  ])("lists nothing when ripgrep %s", async (_why, canned: Canned) => {
    processes.rest = canned;

    await expect(list()).resolves.toBeNull();
  });

  it("lists nothing when the task folder's scan ran out of time", async () => {
    processes.rest = { output: "src/a.ts\0" };
    processes.taskFolder = { timedOut: true };

    await expect(list()).resolves.toBeNull();
  });

  it("lists nothing when ripgrep cannot be launched or found", async () => {
    processes.rest = new Error("the worktree is gone");

    await expect(list()).resolves.toBeNull();

    const lost = new RipgrepWorktreeFilesAdapter({
      processes,
      shell: new ReadyShell(),
      logger,
      ripgrep: { path: () => Promise.reject(new Error("no binary")) },
    });
    await expect(
      lost.list({
        id: TASK_ID,
        worktree: WORKTREE,
        slug: "fix-the-login",
        maxFiles: 10,
      }),
    ).resolves.toBeNull();
    expect(logger.messages("warn")).toEqual([
      "ripgrep could not be launched",
      "ripgrep could not be found",
    ]);
  });

  it("says the list is cut when the output filled its bound, and drops the path cut in half", async () => {
    const full = new Uint8Array(MAX_BYTES).fill("a".charCodeAt(0));
    full.set(encoder.encode("first.ts\0second.ts\0"), 0);
    processes.rest = { output: full };

    await expect(list()).resolves.toEqual({
      files: ["first.ts", "second.ts"],
      truncated: true,
    });
  });
});
