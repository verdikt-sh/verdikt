import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import { fakeSkillDiskOf } from "@repo/core/test-utils/skill-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { CoreAnswers } from "@repo/host/test/core-answers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000b101";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000b101";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const SHIP = "steps:\n  - skill: research\n  - skill: implement\n";
const FROM = "a".repeat(40);
const TO = "b".repeat(40);
const AS = ["--task", TASK];

describe("the code of the runs of a task", () => {
  let bed: CommandBed;
  let runId: string;
  let answers: CoreAnswers;

  beforeEach(async () => {
    bed = await bootCommands();
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
    ]);
    fakeSkillDiskOf(bed.app).put(`${COMMAND_ROOT}/.claude/skills`, [
      { folder: "research", text: "---\nname: research\n---\n" },
      { folder: "implement", text: "---\nname: implement\n---\n" },
    ]);
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "/ship it" });
    await bed.run(["run", "stop", ...AS]);
    const { out } = await bed.run(["run", "list", "--json"]);
    runId = /"runId":\s*"([^"]+)"/u.exec(out)?.[1] ?? "";
    answers = new CoreAnswers(bed.services, {
      listRunCodes: [
        { runId, beforeRestart: 1, branch: "it", source: "checkpoint" },
        {
          runId,
          beforeRestart: null,
          branch: "it-restart",
          source: "worktree",
        },
      ],
      countRunCodes: [
        {
          runId,
          beforeRestart: 1,
          files: 3,
          added: 41,
          removed: 7,
          uncommitted: 2,
          documents: 1,
        },
      ],
      getRunCode: {
        from: FROM,
        to: TO,
        files: [
          {
            path: "src/login.ts",
            change: "modified",
            added: 4,
            removed: 1,
            committed: false,
          },
        ],
        documents: [
          { name: "plan.md", path: "t/plan.md", onDisk: "t/plan.md" },
        ],
      },
      getRunCodeFile: {
        kind: "lines",
        diff: {
          added: 1,
          removed: 0,
          lines: [
            {
              change: "added",
              before: null,
              after: 1,
              text: "const kept = 1;",
            },
          ],
        },
      },
      getWorkFrom: { branch: "it", created: false, blocked: null },
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  function short(): string {
    return runId.slice(-4);
  }

  it("lists each run, before its restart too, with its branch and its counts", async () => {
    const { exit, out } = await bed.run(["run", "code"], { actor: AGENT });
    expect(exit).toBe(0);
    expect(out).toMatch(/ship\s+1\s+1\s+it\s+kept\s+3\s+41\s+7\s+2\s+1$/mu);
    expect(out).toMatch(/ship\s+1\s+-\s+it-restart\s+in the worktree/u);
  });

  it("says a task without a worktree has no code to read", async () => {
    answers.set("listRunCodes", null);
    await expect(bed.run(["run", "code", ...AS])).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("has no worktree here"),
    });
  });

  it("prints the files and the documents of a run, before a restart, against another", async () => {
    const { exit, out } = await bed.run([
      "run",
      "code",
      runId,
      "--before-restart",
      "1",
      "--against",
      "ship",
    ]);
    expect(exit).toBe(0);
    expect(out).toContain(
      'What run 1 of "ship", before restart 1 changed since run 1 of "ship":',
    );
    expect(out).toMatch(/src\/login\.ts\s+changed\s+4\s+1\s+no/u);
    expect(out).toMatch(/plan\.md\s+t\/plan\.md/u);
    expect(out).toContain(
      `Next: verdikt run diff ${short()} --before-restart 1 --against ${short()} <file>`,
    );
    expect(answers.askedOf("getRunCode")).toContainEqual({
      taskId: TASK,
      runId,
      beforeRestart: 1,
      against: { runId, beforeRestart: null },
    });
  });

  it("refuses a restart that is no number, options without a run, and a code not kept", async () => {
    await expect(
      bed.run(["run", "code", runId, "--before-restart", "0"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("--before-restart takes a number, from 1."),
    });
    await expect(
      bed.run(["run", "code", "--before-restart", "1", ...AS]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining(
        `Say which run.\nTry: verdikt run code --task ${TASK.slice(-4)}`,
      ),
    });
    const against = await bed.run([
      "run",
      "code",
      runId,
      "--against",
      runId,
      "--against-restart",
      "1",
    ]);
    expect(against.out).toContain(
      `Next: verdikt run diff ${short()} --against ${short()} --against-restart 1 <file>`,
    );
    answers.set("getRunCode", null);
    await expect(bed.run(["run", "code", runId])).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(
        'The code of run 1 of "ship" was not kept.\nTry: verdikt run code',
      ),
    });
  });

  it("prints what a run changed in a file, between the commits it read", async () => {
    await expect(
      bed.run(["run", "diff", runId, "src/login.ts"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: "+ const kept = 1;\n+1 -0",
    });
    expect(answers.askedOf("getRunCodeFile")).toContainEqual({
      taskId: TASK,
      from: FROM,
      to: TO,
      path: "src/login.ts",
    });
    await expect(
      bed.run(["run", "diff", runId, "src/other.ts"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(`Try: verdikt run code ${short()}`),
    });
    answers.set("getRunCodeFile", { kind: "binary", diff: null });
    await expect(
      bed.run(["run", "diff", runId, "src/login.ts"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: '"src/login.ts" is a binary file: no line to show.',
    });
  });

  it("works from a run without asking, and gives the command that goes back", async () => {
    answers.set("workFromRun", "it");
    answers.set("listForegroundCommands", ["pnpm dev"]);
    const back = ["run", "work-from", runId, "--before-restart", "1"];

    const preview = await bed.run([...back, "--dry-run"]);
    expect(preview).toMatchObject({ exit: 0 });
    expect(preview.out).toContain(
      'Would give the worktree the code of run 1 of "ship", before restart 1, on it.',
    );
    expect(preview.out).toContain("pnpm dev is still running in the terminal");
    expect(preview.out).toContain("Nothing was done.");
    expect(answers.askedOf("workFromRun")).toEqual([]);

    await expect(bed.run(back, { actor: AGENT })).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^The worktree has the code of run 1 of "ship", before restart 1, on it\.\npnpm dev is still running[^\n]+\nUndo: verdikt run work-from \w{4}$/u,
      ),
    });
    expect(answers.askedOf("workFromRun")).toEqual([
      { taskId: TASK, runId, beforeRestart: 1 },
    ]);
  });

  it("names the new branch when the own one of the run is not free", async () => {
    answers.set("getWorkFrom", {
      branch: "it-2",
      created: true,
      blocked: null,
    });
    await expect(
      bed.run([
        "run",
        "work-from",
        runId,
        "--before-restart",
        "1",
        "--dry-run",
      ]),
    ).resolves.toMatchObject({
      out: expect.stringContaining("on a new branch, it-2, since its own"),
    });
  });

  it("does nothing for the run already in the worktree, and refuses what blocks or was not kept", async () => {
    answers.set("workFromRun", null);
    await expect(bed.run(["run", "work-from", runId])).resolves.toMatchObject({
      exit: 0,
      out: 'The worktree already has the code of run 1 of "ship". Nothing was done.',
    });
    const back = ["run", "work-from", runId, "--before-restart", "1"];
    await expect(bed.run(back)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("could not go back"),
    });
    expect(answers.askedOf("workFromRun")).toHaveLength(1);
    answers.set("getWorkFrom", {
      branch: "it",
      created: false,
      blocked: "A rebase is going on in this worktree.",
    });
    await expect(bed.run(back)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("A rebase is going on in this worktree."),
    });
    answers.set("getWorkFrom", null);
    await expect(bed.run(back)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("was not kept"),
    });
    expect(answers.askedOf("workFromRun")).toHaveLength(1);
  });

  it("says on which files and which branch a step plays again, and refuses when they cannot move", async () => {
    const code = {
      branch: "it-restart-2",
      created: true,
      blocked: null,
      isThere: true,
      after: "research",
    };
    answers.set("getRestartCode", code);
    const restart = ["run", "restart", "research", ...AS];
    await expect(bed.run([...restart, "--dry-run"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(
        "The files go back to what they were after research, on a new branch, it-restart-2.",
      ),
    });
    answers.set("getRestartCode", null);
    await expect(bed.run([...restart, "--dry-run"])).resolves.toMatchObject({
      out: expect.stringContaining("they stay as they are now"),
    });
    answers.set("getRestartCode", {
      ...code,
      blocked: "Another run plays.",
    });
    await expect(bed.run(restart)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("Another run plays."),
    });
    answers.set("getRestartCode", code);
    await expect(bed.run(restart)).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Restarted from "research"\.\nThe code is on it-restart-2\. [^\n]+verdikt run code --task \w{4}$/u,
      ),
    });
  });

  it("plays again with the flow changed in the task, only once it changed", async () => {
    await expect(
      bed.run(["run", "again", runId, "--modified", "--local"]),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(
      bed.run(["run", "again", runId, "--modified"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("The flow has not changed since this run."),
    });
    await expect(
      bed.run(["run", "again", runId, "--dry-run"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /It starts on a new branch, \S+, from the files as they are now/u,
      ),
    });
  });
});
