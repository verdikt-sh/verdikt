import {
  FlowService,
  type FrozenScript,
  type OutputRefresher,
} from "@repo/core/modules/flow/flow.service";
import { IN_MEMORY_COPIES } from "@repo/core/modules/script/adapters/script-disk/in-memory-script-disk.adapter";
import { RefreshStepOutputCommand } from "@repo/core/modules/script/commands/refresh-step-output/refresh-step-output.command";
import type { OutputRefreshAnswer } from "@repo/core/modules/script/services/output-refresh/output-refresh.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootScripts,
  SCRIPT_TEST_WORKTREES,
  type ScriptBed,
  scriptTaskId,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const STATUS = '#!/bin/sh\ngh pr view "$1" --json state\n';
const ROOT = "/code/platform";
const WORKTREE = `${SCRIPT_TEST_WORKTREES}/fix-the-login`;
const RUN_ID = "0190a3c2-7b1e-7c00-8000-00000000f10e";
const PR = "https://example.test/pr/482";
const COMMAND = {
  command: "/bin/sh",
  args: [`${IN_MEMORY_COPIES}1/pr-status.sh`],
};
const OPEN = JSON.stringify({
  label: "#482",
  state: "open",
  tone: "warn",
  checks: { passed: 12, running: 1, failed: 0 },
});

describe("OutputRefreshService", () => {
  let bed: ScriptBed;
  let script: FrozenScript;

  beforeEach(async () => {
    bed = await bootScripts();
    await bed.createTask({ index: 1, title: "Fix the login" });
    await settledScript(bed.module, {
      taskId: scriptTaskId(1),
      script: "launch",
      statuses: ["absent"],
    });
    script = {
      level: "project",
      root: ROOT,
      path: "scripts/pr-status.sh",
      fingerprint: bed.module.get(TrustService).fingerprintOf(STATUS),
      content: STATUS,
    };
    bed.scripts.write(`${WORKTREE}/scripts/pr-status.sh`, STATUS);
    const refresher: OutputRefresher = {
      taskId: scriptTaskId(1),
      script,
      value: PR,
    };
    vi.spyOn(bed.module.get(FlowService), "refresher").mockImplementation(
      ({ key }) => Promise.resolve(key === "pr_url" ? refresher : null),
    );
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function refresh(key = "pr_url"): Promise<OutputRefreshAnswer | null> {
    return bed.commands.execute(
      new RefreshStepOutputCommand({ runId: RUN_ID, seq: 0, key }),
    );
  }

  async function trusted(): Promise<void> {
    await bed.module.get(TrustService).approve({
      root: script.root,
      script: script.path,
      content: script.content,
      fingerprint: script.fingerprint,
    });
  }

  it("never runs a refresh: script nobody trusted", async () => {
    await expect(refresh()).resolves.toEqual({
      kind: "failed",
      reason: "untrusted",
      last: null,
      lastAt: null,
    });
    expect(bed.processes.spawned).toEqual([]);
  });

  it("runs the trusted script in the task's worktree with the output's value on stdin, and answers the state it prints", async () => {
    let stdin = "";
    bed.processes.answerRun(COMMAND, {
      output: (input) => {
        stdin = input;
        return OPEN;
      },
    });
    await trusted();

    await expect(refresh()).resolves.toEqual({
      kind: "state",
      state: {
        label: "#482",
        state: "open",
        tone: "warn",
        checks: { passed: 12, running: 1, failed: 0 },
        rows: [],
      },
      at: expect.any(String),
    });
    expect(JSON.parse(stdin)).toEqual({ value: PR });
    expect(bed.processes.spawned).toEqual([
      expect.objectContaining({ cwd: WORKTREE }),
    ]);
  });

  it("keeps the last state it read when a later refresh fails", async () => {
    await trusted();
    bed.processes.answerRun(COMMAND, { output: OPEN });
    const first = await refresh();
    bed.processes.answerRun(COMMAND, { code: 1 });

    await expect(refresh()).resolves.toEqual({
      kind: "failed",
      reason: "exited",
      last: first?.kind === "state" ? first.state : null,
      lastAt: first?.kind === "state" ? first.at : null,
    });
    bed.processes.answerRun(COMMAND, { output: "{}" });
    await expect(refresh()).resolves.toMatchObject({
      kind: "failed",
      reason: "invalid",
      last: { label: "#482" },
    });
  });

  it("runs one play at a time for an output and gives its answer to every caller", async () => {
    await trusted();
    bed.processes.answerRun(COMMAND, { output: OPEN });
    const first = refresh();
    const second = refresh();

    const [one, two] = await Promise.all([first, second]);

    expect(one).toMatchObject({ kind: "state", state: { label: "#482" } });
    expect(two).toEqual(one);
    expect(bed.processes.spawned).toHaveLength(1);
  });

  it("refuses a script whose file in the worktree is not the one frozen at launch", async () => {
    await trusted();
    bed.scripts.write(`${WORKTREE}/scripts/pr-status.sh`, "echo changed\n");

    await expect(refresh()).resolves.toMatchObject({
      kind: "failed",
      reason: "changed",
    });
    expect(bed.processes.spawned).toEqual([]);
  });

  it("answers a failure when the task has no worktree any more", async () => {
    await trusted();
    vi.spyOn(bed.module.get(WorktreeService), "placeOf").mockResolvedValue(
      null,
    );

    await expect(refresh()).resolves.toMatchObject({
      kind: "failed",
      reason: "no-worktree",
    });
    expect(bed.processes.spawned).toEqual([]);
  });

  it("answers nothing for an output without a refresh: script", async () => {
    await expect(refresh("notes")).resolves.toBeNull();
  });
});
