import { SessionService } from "@repo/core/modules/session/session.service";
import type { Actor } from "@repo/host/command/actor";
import { type AnyRunner, planned } from "@repo/host/command/command-plan";
import {
  bootCommands,
  type CommandBed,
  type CommandRan,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const LOGIN = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SEARCH = "0190a3c2-7b1e-7c00-8000-00000000b002";
const LOGIN_SESSION = "0190a3c2-7b1e-7c00-9000-00000000a001";
const SEARCH_SESSION = "0190a3c2-7b1e-7c00-9000-00000000b002";
const FOLDER = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const DOCUMENTS = `${FOLDER}/.verdikt/tasks/fix-the-login`;
const AGENT: Actor = {
  kind: "session",
  taskId: LOGIN,
  sessionId: LOGIN_SESSION,
};
const SCRIPT: Actor = { kind: "step", taskId: LOGIN, runId: "r", seq: 2 };

const MIXED: ReadonlyMap<string, AnyRunner> = new Map<string, AnyRunner>([
  [
    "task pin",
    {
      plan: () =>
        Promise.resolve({
          kind: "do",
          calls: [
            planned("task.pin", {
              input: { taskId: LOGIN },
              about: { title: "Fix the login" },
            }),
            planned("script.trust", {
              input: { taskId: LOGIN, script: "launch", fingerprint: "seen" },
              about: { title: "launch.sh" },
            }),
          ],
        }),
    },
  ],
  [
    "secret set",
    {
      plan: ({ words }) =>
        Promise.resolve({
          kind: "do",
          calls: [
            planned("flowSecret.set", {
              input: {
                from: { taskId: null },
                name: String(words.name),
                value: "",
                flows: null,
                tools: [],
              },
              about: {
                title: String(words.name),
                hidden: { field: "value", label: "Value", atLeast: 1 },
              },
            }),
          ],
        }),
    },
  ],
]);

describe("CommandServer", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands({ runners: MIXED });
    await bed.createTask({
      id: LOGIN,
      sessionId: LOGIN_SESSION,
      prompt: "Fix the login",
    });
    await bed.createTask({
      id: SEARCH,
      sessionId: SEARCH_SESSION,
      prompt: "Speed up the search",
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors, "a command failed unexpectedly");
    }
  });

  function left(): Promise<CommandRan> {
    return bed.run(["document", "list", "--task", "a001"]);
  }

  async function titlesNow(): Promise<unknown[]> {
    const { out } = await bed.run(["task", "list", "--json"]);
    const read: unknown = JSON.parse(out);
    const tasks: unknown = Reflect.get(Object(read), "tasks");
    return Array.isArray(tasks)
      ? tasks.map((task: unknown): unknown =>
          Reflect.get(Object(task), "title"),
        )
      : [];
  }

  async function answered(allowed: boolean): Promise<void> {
    await vi.waitFor(() => {
      expect(bed.questions.open()).toHaveLength(1);
    });
    await bed.questions.answer(bed.questions.open()[0]?.id ?? "", {
      allowed,
      hidden: null,
      settled: false,
      published: null,
    });
  }

  it("lists the tasks to a person as columns, and as data with --json", async () => {
    const { exit, out } = await bed.run(["task", "list"]);
    expect(exit).toBe(0);
    expect(out.split("\n")[0]).toMatch(/^ID +TITLE +STATE +DOING +REPO/u);
    expect(out).toMatch(/a001 +Fix the login +on/u);
    await expect(titlesNow()).resolves.toEqual(
      expect.arrayContaining(["Fix the login", "Speed up the search"]),
    );
  });

  it("archives by the end of an id, says how to undo it, and undoes it", async () => {
    const archived = await bed.run(["task", "archive", "b002"]);
    expect(archived).toMatchObject({
      exit: 0,
      out: 'Archived "Speed up the search" (b002). Undo: verdikt task restore b002',
    });
    await expect(titlesNow()).resolves.toEqual(["Fix the login"]);
    await expect(bed.run(["task", "restore", "b002"])).resolves.toMatchObject({
      exit: 0,
    });
  });

  it("only says what an archive would do with --dry-run", async () => {
    const { exit, out } = await bed.run([
      "task",
      "archive",
      "a001",
      "--dry-run",
    ]);
    expect(exit).toBe(0);
    expect(out).toContain('Would archive "Fix the login" (a001).');
    await expect(titlesNow()).resolves.toHaveLength(2);
  });

  it.each([
    ["task", "archive"],
    ["task", "off"],
    ["session", "archive"],
    ["session", "off"],
  ])(
    "never ends the session of who types a bare %s %s, and gives its id",
    async (noun, verb) => {
      const { exit, err } = await bed.run([noun, verb], { actor: AGENT });
      expect(exit).toBe(2);
      expect(err).toContain(`Usage: verdikt ${noun} ${verb} <${noun}...>`);
      expect(err).toContain(
        `Yours is ${(noun === "task" ? LOGIN : LOGIN_SESSION).slice(-4)}.`,
      );
      await expect(titlesNow()).resolves.toContain("Fix the login");
    },
  );

  it("takes --json before the command as well as after", async () => {
    const after = await bed.run(["task", "list", "--json"]);
    await expect(bed.run(["--json", "task", "list"])).resolves.toEqual(after);
    await expect(bed.run(["task", "--json", "list"])).resolves.toEqual(after);
  });

  it("says before it does that the session ends with it", async () => {
    const { exit, err, out } = await bed.run(
      ["task", "archive", LOGIN.slice(-4)],
      { actor: AGENT },
    );
    expect(exit).toBe(0);
    expect(err).toContain("This session ends with it.");
    expect(out).toContain('Archived "Fix the login"');
    await expect(titlesNow()).resolves.toEqual(["Speed up the search"]);
  });

  it("tells a mistyped command from a refused one", async () => {
    await expect(bed.run(["task", "archve", "a001"])).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining('Did you mean "task archive"?'),
    });
    await expect(bed.run(["task", "archive", "zzzz"])).resolves.toMatchObject({
      exit: 1,
      err: 'No task is named "zzzz".\nTry: verdikt task list',
    });
    const json = await bed.run(["task", "archive", "zzzz", "--json"]);
    expect(JSON.parse(json.err)).toEqual({
      error: {
        code: "COMMAND.NOT_FOUND",
        message: 'No task is named "zzzz".',
        help: "verdikt task list",
      },
    });
  });

  it("promises no name of a procedure in the data of a dry run", async () => {
    const { out } = await bed.run([
      "task",
      "archive",
      LOGIN.slice(-4),
      "--dry-run",
      "--json",
    ]);
    expect(JSON.parse(out)).toEqual({
      command: "task archive",
      wouldRun: [{ id: LOGIN, title: "Fix the login", detail: null }],
    });
  });

  it("prints the help of what is asked for", async () => {
    await expect(bed.run([])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Next: verdikt help <word>"),
    });
    await expect(bed.run(["task", "archive", "--help"])).resolves.toMatchObject(
      { out: expect.stringContaining("Example: verdikt task archive") },
    );
  });

  describe("what cannot be undone", () => {
    const DELETE = ["document", "delete", "notes.md", "plan.md"];

    beforeEach(() => {
      for (const name of ["notes.md", "plan.md"]) {
        bed.fakes.disk.writeFile({
          path: `${DOCUMENTS}/${name}`,
          content: "# Kept",
        });
      }
    });

    it("needs a yes from a person at a terminal, and --yes in a script of theirs", async () => {
      const typed = [...DELETE, "--task", "a001"];
      const refused = await bed.run(typed, { tty: true, answer: "n" });
      expect(refused).toMatchObject({
        exit: 1,
        asked: [
          'Delete the documents "notes.md", "plan.md"? This can\'t be undone. [y/N] ',
        ],
      });
      await expect(bed.run(typed)).resolves.toMatchObject({
        exit: 2,
        err: expect.stringContaining("--yes"),
      });
      expect((await left()).out).toContain("notes.md");

      await expect(bed.run([...typed, "--yes"])).resolves.toMatchObject({
        exit: 0,
      });
      expect((await left()).out).not.toContain("notes.md");
    });

    it("puts one question for an agent's two documents, and does it on a yes", async () => {
      const running = bed.run(DELETE, { actor: AGENT });
      await vi.waitFor(() => {
        expect(bed.questions.open()).toHaveLength(1);
      });
      expect(bed.questions.open()[0]).toMatchObject({
        asker: "Claude",
        action: "delete the documents",
        subjects: ['"notes.md"', '"plan.md"'],
        cannotUndo: true,
        owner: { kind: "session", sessionId: LOGIN_SESSION },
      });
      expect((await left()).out).toContain("notes.md");
      await answered(true);
      await expect(running).resolves.toMatchObject({
        exit: 0,
        out: 'Deleted "notes.md", "plan.md".',
      });
      expect((await left()).out).not.toContain("plan.md");
    });

    it("does nothing on a no, and tells the agent not to insist", async () => {
      const running = bed.run([...DELETE, "--yes"], { actor: AGENT });
      await answered(false);
      await expect(running).resolves.toMatchObject({
        exit: 1,
        err: expect.stringMatching(
          /^Asked the user [^]*\nThe user said no\. Do not try again another way\.$/u,
        ),
      });
      expect((await left()).out).toContain("notes.md");
    });

    it("leaves the question open when nobody answers, does it once allowed, and says so later", async () => {
      const { exit, err } = await bed.run(DELETE, { actor: AGENT });
      expect(exit).toBe(3);
      expect(err).toMatch(/verdikt question show [0-9a-f]{4} --wait/u);
      const id = /show ([0-9a-f]{4})/u.exec(err)?.[1] ?? "";
      await expect(
        bed.run(["question", "show", id], { actor: AGENT }),
      ).resolves.toMatchObject({ exit: 3 });

      await answered(true);

      expect((await left()).out).not.toContain("notes.md");
      await expect(
        bed.run(["question", "show", id], { actor: AGENT }),
      ).resolves.toMatchObject({
        exit: 0,
        out: expect.stringContaining("Deleted"),
      });
    });

    it("does it whole after the agent stopped its command", async () => {
      const stop = new AbortController();
      const running = bed.run(DELETE, { actor: AGENT, signal: stop.signal });
      await vi.waitFor(() => {
        expect(bed.questions.open()).toHaveLength(1);
      });
      stop.abort();
      await running;
      await answered(true);
      expect((await left()).out).not.toContain("notes.md");
      expect((await left()).out).not.toContain("plan.md");
    });

    it("does nothing when a document went away between the question and the yes", async () => {
      const running = bed.run(DELETE, { actor: AGENT });
      await vi.waitFor(() => {
        expect(bed.questions.open()).toHaveLength(1);
      });
      bed.fakes.disk.files.delete(`${DOCUMENTS}/plan.md`);
      await answered(true);
      const { exit, err } = await running;
      expect(exit).toBe(1);
      expect(err).toContain('No document is named "plan.md".');
      expect((await left()).out).toContain("notes.md");
    });

    it("lets a person answer from a terminal, never an agent", async () => {
      const running = bed.run(DELETE, { actor: AGENT });
      await vi.waitFor(() => {
        expect(bed.questions.open()).toHaveLength(1);
      });
      const id = (bed.questions.open()[0]?.id ?? "").slice(-4);
      await expect(
        bed.run(["question", "answer", id, "yes"], { actor: AGENT }),
      ).resolves.toMatchObject({ exit: 3 });
      expect((await bed.run(["question", "list"])).out).toContain(id);
      await bed.run(["question", "answer", id, "no"]);
      await expect(running).resolves.toMatchObject({ exit: 1 });
    });
  });

  it("asks before the first write when only a later one needs a yes", async () => {
    await expect(
      bed.run(["task", "pin", "a001"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    expect(bed.questions.open()).toHaveLength(1);
    const { out } = await bed.run(["task", "list", "--json"]);
    expect(out).toContain('"pinned":false');
    expect(out).not.toContain('"pinned":true');
  });

  it("asks a hidden value out of the line, and never prints it", async () => {
    const typed = ["secret", "set", "NPM_TOKEN"];
    const { asked, frames, exit } = await bed.run(typed, {
      tty: true,
      answer: "s3cr3t",
    });
    expect(asked).toEqual(["Value: "]);
    expect(exit).toBe(0);
    expect(JSON.stringify(frames)).not.toContain("s3cr3t");
    await expect(bed.run(typed)).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("on standard input"),
    });
  });

  it("tells a waiting agent that Verdikt closed, with nothing done", async () => {
    const running = bed.run(["task", "pin", "a001"], { actor: AGENT });
    await vi.waitFor(() => {
      expect(bed.questions.open()).toHaveLength(1);
    });
    await bed.quit();
    await expect(running).resolves.toMatchObject({
      exit: 4,
      err: expect.stringMatching(/\nVerdikt closed\. Nothing was done\.$/u),
    });
  });

  it("asks for a script step that reaches out of its own task", async () => {
    await expect(
      bed.run(["task", "unpin", "a001"], { actor: SCRIPT }),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["task", "unpin", "b002", "--yes"], { actor: SCRIPT }),
    ).resolves.toMatchObject({ exit: 3 });
    expect(bed.questions.open()[0]).toMatchObject({
      asker: "A script step",
      owner: { kind: "step", runId: "r", seq: 2 },
    });
  });

  it("asks before a sandboxed agent starts what runs out of its sandbox", async () => {
    bed.app.get(SessionService).lockWith({
      lockOf: () => Promise.resolve({ kind: "folder", folder: "/lock" }),
    });
    await expect(
      bed.run(["task", "on", "b002"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    await expect(
      bed.run(["task", "off", "b002"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 0 });
  });
});
