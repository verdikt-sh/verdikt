import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000a001";
const DOCUMENTS =
  "/fake/home/Verdikt/worktrees/platform/fix-the-login/.verdikt/tasks/fix-the-login";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const PLAN = "# Plan\n\nShip it next week.\n\n- Ask the client\n";

function lastId(text: string): string {
  return /\((\w{4})\)/u.exec(text)?.[1] ?? "";
}

describe("the comment commands", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    bed.fakes.disk.writeFile({ path: `${DOCUMENTS}/plan.md`, content: PLAN });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("opens a thread on quoted words, answers it, edits, settles and lists it, asking nothing of an agent", async () => {
    const as = { actor: AGENT };
    const added = await bed.run(
      ["comment", "add", "plan.md", "Which date?", "--quote", "next week"],
      as,
    );
    expect(added).toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Commented on "plan\.md" \(\w{4}\)\. Undo: verdikt comment delete \w{4}$/u,
      ),
    });
    const id = lastId(added.out);

    await expect(
      bed.run(["comment", "reply", id, "Friday"], as),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining('Replied to "Which date?"'),
    });
    await expect(
      bed.run(["comment", "edit", id, "Which day?"], as),
    ).resolves.toMatchObject({ exit: 0 });

    const listed = await bed.run(["comment", "list", "plan.md"], as);
    expect(listed.out).toContain('on "next week"');
    expect(listed.out).toContain("Which day?");
    expect(listed.out).toContain("Friday");

    await expect(
      bed.run(["comment", "resolve", id], as),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Undo: verdikt comment reopen"),
    });
    await expect(bed.run(["comment", "list"], as)).resolves.toMatchObject({
      out: "No open comment. 1 resolved: add --resolved.",
    });
    await expect(bed.run(["comment", "reopen", id], as)).resolves.toMatchObject(
      { exit: 0 },
    );
  });

  it.each([
    "./plan.md:3",
    "plan.md#L3",
    `${DOCUMENTS}/plan.md:3`,
    ".verdikt/tasks/fix-the-login/plan.md:3",
  ])("finds the document and its line in %s", async (word) => {
    await expect(
      bed.run(["comment", "add", word, "Sure?", "--task", "a001"]),
    ).resolves.toMatchObject({ exit: 0 });
    const { out } = await bed.run(["comment", "list", "--task", "a001"]);
    expect(out).toContain("plan.md:3  open");
  });

  it("refuses several lines, and says how to name one", async () => {
    await expect(
      bed.run(["comment", "add", "plan.md:3-5", "Sure?", "--task", "a001"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining('Name one line: "plan.md:3".'),
    });
  });

  it("knows the task from the folder a person stands in", async () => {
    const [cwd = ""] = DOCUMENTS.split("/.verdikt");
    await expect(
      bed.run(["comment", "add", "plan.md:3", "Sure?"], { cwd: `${cwd}/src` }),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["comment", "add", "plan.md:3", "Sure?"], { cwd: "/elsewhere" }),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("Say which task"),
    });
  });

  it("keeps the lines of a comment, under its author", async () => {
    const body = "Two things:\n\n- the date\n- the client";
    await bed.run(["comment", "add", "plan.md:3", body, "--task", "a001"]);
    const { out } = await bed.run(["comment", "list", "--task", "a001"]);
    expect(out).toMatch(
      /\n {4}\w{4} {2}.+\n {6}Two things:\n\n {6}- the date\n {6}- the client$/u,
    );
  });

  it("comments on a line, and says when the words it held on to are gone", async () => {
    const as = ["--task", "a001"];
    await expect(
      bed.run(["comment", "add", "plan.md:5", "Which client?", ...as]),
    ).resolves.toMatchObject({ exit: 0 });
    const shown = await bed.run(["comment", "list", ...as]);
    expect(shown.out).toMatch(
      /^\w{4} {2}plan\.md:5 {2}open\n {2}on "Ask the client"\n/u,
    );
    await expect(
      bed.run(["comment", "add", "plan.md:4", "Hm", ...as]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("Line 4 has no words"),
    });
    await expect(
      bed.run(["comment", "add", "plan.md:5", "Hm", "--line", "3", ...as]),
    ).resolves.toMatchObject({ exit: 2 });

    bed.fakes.disk.writeFile({
      path: `${DOCUMENTS}/plan.md`,
      content: "# Plan\n",
    });
    const lost = await bed.run(["comment", "list", ...as]);
    expect(lost.out).toContain("plan.md  open, outdated");
    const { out } = await bed.run(["comment", "list", "--json", ...as]);
    expect(JSON.parse(out)).toMatchObject({
      threads: [{ outdated: true, line: null }],
    });
  });

  it("names the AI after its user, until the user rewrites the words, which it then changes only when allowed", async () => {
    const as = { actor: AGENT };
    const added = await bed.run(
      ["comment", "add", "plan.md", "Which date?", "--quote", "next week"],
      as,
    );
    const id = lastId(added.out);
    const listed = async (): Promise<string> =>
      (await bed.run(["comment", "list", "plan.md"], as)).out;
    expect(await listed()).toMatch(/ via Claude {2}.*\n {6}Which date\?/u);

    await expect(
      bed.run(["comment", "edit", id, "Which day?"]),
    ).resolves.toMatchObject({ exit: 0, err: "" });
    expect(await listed()).toContain("Which day?");
    expect(await listed()).not.toContain("via");

    await expect(
      bed.run(["comment", "edit", id, "Which hour?"], as),
    ).resolves.toMatchObject({ exit: 3 });
    expect(bed.questions.open()).toMatchObject([
      {
        action: "write again the comment",
        details: [
          "You wrote this comment by hand",
          "Now: Which day?\nThen: Which hour?",
        ],
      },
    ]);
    expect(await listed()).toContain("Which day?");
  });

  it("comments on the whole document through its first words when none are quoted", async () => {
    await bed.run(["comment", "add", "plan.md", "Nice", "--task", "a001"]);
    const { out } = await bed.run([
      "comment",
      "list",
      "--task",
      "a001",
      "--json",
    ]);
    expect(JSON.parse(out)).toMatchObject({
      threads: [{ anchor: { unit: "block", exact: "Plan" } }],
    });
  });

  it("deletes what a person confirms, and a wrong name does nothing", async () => {
    const added = await bed.run([
      "comment",
      "add",
      "plan.md",
      "Oops",
      "--task",
      "a001",
    ]);
    const id = lastId(added.out);
    await expect(bed.run(["comment", "delete", id])).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining('delete the comment "Oops". Add --yes'),
    });
    await expect(
      bed.run(["comment", "delete", id, "--yes"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["comment", "delete", "zzzz", "--yes"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: 'No comment is named "zzzz".\nTry: verdikt comment list',
    });
  });

  it("marks a thread or a whole task read, and says why one's own comment stays read", async () => {
    const added = await bed.run([
      "comment",
      "add",
      "plan.md",
      "Hm",
      "--task",
      "a001",
    ]);
    const id = lastId(added.out);
    await expect(bed.run(["comment", "mark-read", id])).resolves.toMatchObject({
      exit: 0,
    });
    await expect(
      bed.run(["comment", "mark-read", "--all", "--task", "a001"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(bed.run(["comment", "mark-read"])).resolves.toMatchObject({
      exit: 2,
    });
    await expect(
      bed.run(["comment", "mark-unread", id]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("A comment you wrote is always read."),
    });
  });
});
