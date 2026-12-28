import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { CoreAnswers } from "@repo/host/test/core-answers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LOGIN = "0190a3c2-7b1e-7c00-8000-00000000a001";
const LOGIN_SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const DOCS = "0190a3c2-7b1e-7c00-8000-00000000a002";
const DOCS_SESSION = "0190a3c2-7b1e-7c00-9000-00000000c002";
const AGENT: Actor = {
  kind: "session",
  taskId: LOGIN,
  sessionId: LOGIN_SESSION,
};

const LAST_ASKS = [
  "version: 2",
  "steps:",
  "  - id: scope",
  "    ask: Ship it?",
  "    next: { yes: end, no: end }",
  "",
].join("\n");

describe("the task commands", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({
      id: LOGIN,
      sessionId: LOGIN_SESSION,
      prompt: "Fix the login",
    });
    await bed.createTask({
      id: DOCS,
      sessionId: DOCS_SESSION,
      prompt: "Write the docs",
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  async function titles(): Promise<string[]> {
    const { out } = await bed.run(["task", "list", "--json"]);
    const { tasks }: { tasks: { title: string }[] } = JSON.parse(out);
    return tasks.map(({ title }) => title);
  }

  it("starts a task with its session, and says how to follow and undo it", async () => {
    const started = await bed.run(["task", "new", "Rate limit the API"]);

    expect(started).toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Started "Rate limit the API" \((\w{4})\) in platform\. Follow it: verdikt task show \1\. Undo: verdikt task archive \1$/u,
      ),
    });
    await expect(titles()).resolves.toContain("Rate limit the API");
  });

  it("starts a personal task when asked for one, and refuses inputs without a flow", async () => {
    await expect(
      bed.run(["task", "new", "Mine", "--organization", "personal"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["task", "new", "ship", "--input", "who=Bo"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("the prompt starts with none"),
    });
  });

  it("refuses to list archived tasks that wait", async () => {
    await expect(
      bed.run(["task", "list", "--archived", "--needs-you"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("not both"),
    });
  });

  it("starts nothing in a repo or from a branch it does not know", async () => {
    await expect(
      bed.run(["task", "new", "Do it", "--repo", "nowhere"]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["task", "new", "Do it", "--branch", "nowhere"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("verdikt repo branches platform"),
    });
    await expect(titles()).resolves.toHaveLength(2);
  });

  it("never lets an agent start a task with more rights than its own", async () => {
    await expect(
      bed.run(["task", "new", "Do it", "--permission", "full-access"], {
        actor: AGENT,
      }),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("more rights than yours"),
    });
    await expect(titles()).resolves.toHaveLength(2);
  });

  it("shows which tasks are pinned only once one is", async () => {
    const before = await bed.run(["task", "list"]);
    expect(before.out).not.toContain("PINNED");

    await bed.run(["task", "pin", "a001"]);

    const after = await bed.run(["task", "list"]);
    expect(after.out).toMatch(/^a001 +Fix the login +yes/mu);
    expect(after.out).toMatch(/^a002 +Write the docs +no/mu);
  });

  it("moves a task before another one, then to the end", async () => {
    const [first = "", last = ""] = await titles();

    await expect(
      bed.run(["task", "move", last, "--before", first]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(`before "${first}"`),
    });
    await expect(titles()).resolves.toEqual([last, first]);

    await bed.run(["task", "move", last]);
    await expect(titles()).resolves.toEqual([first, last]);
  });

  it("lists the pinned tasks first, as the sidebar does", async () => {
    await bed.run(["task", "pin", "a002"]);
    const { out } = await bed.run(["task", "list"]);
    expect(out.indexOf("a002")).toBeLessThan(out.indexOf("a001"));
    await bed.run(["task", "unpin", "a002"]);
    await bed.run(["task", "pin", "a001"]);
    const again = await bed.run(["task", "list"]);
    expect(again.out.indexOf("a001")).toBeLessThan(again.out.indexOf("a002"));
  });

  it("names the agent installed on this device", async () => {
    await expect(bed.run(["agent", "list"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^AGENT +DEFAULT +VERSION +PATH\nClaude +yes +\S+ +\/\S+claude$/u,
      ),
    });
  });

  it("gives back the former title when it renames", async () => {
    await expect(
      bed.run(["task", "rename", "a001", "Fix the sign-in"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(
        "Undo: verdikt task rename a001 'Fix the login'",
      ),
    });
  });

  it("says that the sessions of a task turned on are still off", async () => {
    await bed.run(["task", "off", "a001"]);

    await expect(bed.run(["task", "on", "a001"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("verdikt session on c001"),
    });
  });

  it("shows a task, the agent's own when it names none, and an archived one with the way back", async () => {
    const own = await bed.run(["task", "show"], { actor: AGENT });
    expect(own.out).toMatch(/^title +Fix the login$/mu);
    expect(own.out).toMatch(/^c001 +Fix the login/mu);

    await bed.run(["task", "archive", "a002"]);
    const archived = await bed.run(["task", "show", "a002"]);
    expect(archived.out).toMatch(/^state +archived$/mu);
    expect(archived.out).toContain("verdikt task restore a002");
  });

  it("waits for a restored task, and says why its worktree is not back", async () => {
    await bed.run(["task", "archive", "a001"]);

    await expect(
      bed.run(["task", "restore", "a001", "--wait"]),
    ).resolves.toMatchObject({
      exit: 1,
      out: expect.stringContaining(
        "its worktree could not be restored (path-occupied)",
      ),
    });
  });

  it("shows a task whose worktree could not be made, and how to try again", async () => {
    bed.fakes.git.removeRepository(COMMAND_ROOT);
    await bed.createTask({
      id: "0190a3c2-7b1e-7c00-8000-00000000a009",
      sessionId: "0190a3c2-7b1e-7c00-9000-00000000c009",
      prompt: "It cannot start",
    });
    await vi.waitFor(async () => {
      await expect(bed.run(["task", "show", "a009"])).resolves.toMatchObject({
        exit: 0,
        out: expect.stringMatching(
          /folder +failed: repo-missing\nfix +try again: verdikt task retry-worktree a009/u,
        ),
      });
    });
  });

  it.each([
    { wait: [], told: "Restored .*, its worktree is being made again\\." },
    { wait: ["--wait"], told: "Restored .* \\(a001\\) in /\\S+\\. See" },
  ])(
    "says of a missing worktree what is done so far, $wait",
    async ({ wait, told }) => {
      const path = await vi.waitFor(async () => {
        const { out } = await bed.run(["task", "show", "a001"]);
        const [, folder = ""] = /^folder +(\/.+)$/mu.exec(out) ?? [];
        expect(folder).not.toBe("");
        return folder;
      });
      bed.fakes.disk.dropFolder(path);
      bed.fakes.git.dropFolder(path);

      await expect(
        bed.run(["task", "restore-worktree", "a001", ...wait]),
      ).resolves.toMatchObject({
        exit: 0,
        out: expect.stringMatching(new RegExp(told, "u")),
      });
    },
  );

  it("repairs only a worktree that is broken", async () => {
    for (const verb of ["restore-worktree", "retry-worktree"]) {
      await expect(bed.run(["task", verb, "a001"])).resolves.toMatchObject({
        exit: 1,
        err: expect.stringContaining("Nothing was done."),
      });
    }
  });

  it("says that the run of an archived task comes back with it", async () => {
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "last", text: LAST_ASKS },
    ]);
    const { out } = await bed.run(["task", "new", "/last", "--json"]);
    const { taskId, runId }: { taskId: string; runId: string } =
      JSON.parse(out);
    const run = `The run "last" (${runId.slice(-4)})`;

    const preview = await bed.run(["task", "archive", taskId, "--dry-run"]);
    expect(preview.out).toContain(
      `${run} would be interrupted where it is, and comes back with the task.`,
    );
    const archived = await bed.run(["task", "archive", taskId]);
    expect(archived.out).toContain(
      `${run} is interrupted where it is, and comes back with the task.`,
    );
    await expect(bed.run(["task", "restore", taskId])).resolves.toMatchObject({
      exit: 0,
    });
    await expect(bed.run(["run", "show", runId])).resolves.toMatchObject({
      out: expect.stringContaining("Ship it?"),
    });
  });

  it("says once that Verdikt put the files of a worktree back", async () => {
    const answers = new CoreAnswers(bed.services, { getPutBack: true });
    await expect(bed.run(["task", "show", "a001"])).resolves.toMatchObject({
      out: expect.stringMatching(/^put back +Verdikt closed while/mu),
    });
    expect(answers.askedOf("getPutBack")).toHaveLength(1);
  });

  it("takes nothing back from an organization for a personal task", async () => {
    await expect(
      bed.run(["task", "move-to-personal", "a001", "--yes"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("is already personal: only you see it."),
    });
  });

  it("shows no task to an organization when it is connected to none", async () => {
    await expect(
      bed.run(["task", "move-to-organization", "a001"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("connected to no organization"),
    });
  });
});
