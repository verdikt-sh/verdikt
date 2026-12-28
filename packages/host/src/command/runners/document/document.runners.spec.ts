import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { CoreAnswers } from "@repo/host/test/core-answers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const WORKTREE = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const DOCUMENTS = `${WORKTREE}/.verdikt/tasks/fix-the-login`;
const PLAN = "# Plan\n\nKeep the address.\n";

describe("the document, file and search commands", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    bed.fakes.disk.writeFile({ path: `${DOCUMENTS}/plan.md`, content: PLAN });
    bed.fakes.disk.writeFile({ path: `${DOCUMENTS}/notes.md`, content: PLAN });
    bed.fakes.disk.writeBytes({
      path: `${WORKTREE}/data.bin`,
      bytes: Uint8Array.of(255, 254, 0, 1),
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("prints a document as it is written, and where it is", async () => {
    const read = await bed.run(["document", "read", "plan.md"], {
      actor: AGENT,
    });
    expect(read).toMatchObject({ exit: 0 });
    const data = await bed.run([
      "document",
      "read",
      "plan.md",
      "--task",
      "a001",
      "--json",
    ]);
    expect(JSON.parse(data.out)).toMatchObject({ content: PLAN, base64: null });

    await expect(
      bed.run(["document", "read", "plan.md", "--path", "--task", "a001"]),
    ).resolves.toMatchObject({ out: `${DOCUMENTS}/plan.md` });
  });

  it("reads the documents of an archived task without restoring it", async () => {
    await bed.run(["task", "archive", "a001"]);

    await expect(
      bed.run(["document", "list", "--task", "a001"]),
    ).resolves.toMatchObject({
      out: expect.stringMatching(/^plan\.md +Plan/mu),
    });
    await expect(
      bed.run(["document", "read", "plan.md", "--task", "a001", "--json"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(JSON.stringify(PLAN)),
    });
    const shown = await bed.run(["task", "show", "a001"]);
    expect(shown.out).toMatch(/^state +archived$/mu);
    expect(shown.out).toMatch(/^plan\.md +Plan/mu);
  });

  it("names the task in what it says to run next, unless it is the agent's own", async () => {
    await expect(
      bed.run(["document", "read", "nope.md", "--task", "a001"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt document list --task a001"),
    });
    await expect(
      bed.run(["document", "read", "nope.md"], { actor: AGENT }),
    ).resolves.toMatchObject({
      err: expect.stringMatching(/verdikt document list$/u),
    });
  });

  it("lists by their name the documents one title names", async () => {
    await expect(
      bed.run(["document", "read", "Plan", "--task", "a001"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringMatching(/^ {2}notes\.md$/mu),
    });
  });

  it("asks nobody to delete the first prompt of a task, which stays", async () => {
    await expect(
      bed.run(["document", "delete", "plan.md", "task.md"], { actor: AGENT }),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("Nothing was deleted."),
    });
    expect(bed.questions.open()).toEqual([]);
    const listed = await bed.run(["document", "list", "--task", "a001"]);
    expect(listed.out).toContain("plan.md");
  });

  it("deletes once a document named twice", async () => {
    await expect(
      bed.run([
        "document",
        "delete",
        "plan.md",
        "plan.md",
        "--task",
        "a001",
        "--yes",
      ]),
    ).resolves.toMatchObject({ exit: 0, out: 'Deleted "plan.md".' });
  });

  it("deletes several documents at once, and names each in the question", async () => {
    await expect(
      bed.run(["document", "delete", "plan.md", "notes.md"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    expect(bed.questions.open()).toMatchObject([
      {
        action: "delete the documents",
        subjects: ['"plan.md"', '"notes.md"'],
      },
    ]);
    await expect(
      bed.run([
        "document",
        "delete",
        "plan.md",
        "notes.md",
        "--task",
        "a001",
        "--yes",
      ]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Deleted "plan.md", "notes.md".',
    });
    const { out } = await bed.run(["document", "list", "--task", "a001"]);
    expect(out).not.toContain("notes.md");
  });

  it("lists what a run and its variants wrote, and where each comes from", async () => {
    const listed = {
      kind: "markdown",
      title: "Plan",
      excerpt: "",
      modifiedAt: "2026-12-01T10:00:00.000Z",
      initialPrompt: false,
      fingerprint: null,
    };
    const folder = ".verdikt/tasks/fix-the-login";
    const answers = new CoreAnswers(bed.services, {
      listDocuments: {
        documents: [
          "plan.md",
          "variants/terse@r2/a.md",
          "variants/_run@r2/b.md",
        ].map((name) => ({ ...listed, name, path: `${folder}/${name}` })),
        variantDocuments: [
          {
            ...listed,
            name: "c.md",
            path: ".verdikt/runs/r3/try/careful/c.md",
          },
        ],
      },
    });
    const as = ["document", "list", "--task", "a001"];
    const { out } = await bed.run(as);
    expect(out).toMatch(/^plan\.md +Plan +- /mu);
    expect(out).toMatch(/^a\.md +Plan +variant terse, run 2 /mu);
    expect(out).toMatch(/^b\.md +Plan +run 2 /mu);
    expect(out).toMatch(
      /^c\.md +Plan +variant careful, run 3 .*\.verdikt\/runs\/r3\/try\/careful\/c\.md$/mu,
    );
    expect(out).toContain("verdikt file read <file>");
    const json = await bed.run([...as, "--json"]);
    expect(JSON.parse(json.out)).toMatchObject({
      variantDocuments: [{ name: "c.md" }],
    });
    expect(answers.askedOf("listDocuments")).toHaveLength(2);
  });

  it("prints no file that is neither text, an image nor a PDF", async () => {
    await expect(
      bed.run(["file", "read", "data.bin", "--task", "a001"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining('"data.bin" holds neither text'),
    });
    await expect(
      bed.run(["file", "read", "../../secret", "--task", "a001"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("gives no link to a document of a personal task", async () => {
    await expect(
      bed.run(["document", "link", "plan.md", "--task", "a001"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt task move-to-organization a001"),
    });
  });

  it("finds a document by its words and those of its task, with the command that opens it", async () => {
    await expect(bed.run(["search", "plan", "login"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("verdikt document read plan.md --task a001"),
    });
    await expect(bed.run(["search", "nowhere"])).resolves.toMatchObject({
      exit: 0,
      out: 'Nothing holds "nowhere". The words of conversations are not searched.',
    });
    await expect(bed.run(["search", " "])).resolves.toMatchObject({ exit: 2 });
  });
});
