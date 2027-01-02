import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import { hardKill } from "@repo/host/test/process-probe";

import { openBoard } from "./board-screen.js";
import { commandData, runCommand } from "./command-client.js";
import { openDocument } from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { createGitRepo, installSlowGit, type SlowGit } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  fakeClaude,
  openNewTask,
  openTaskWork,
  submitSession,
} from "./new-task-screen.js";
import { writeTaskDocument } from "./reader-screen.js";
import { connectedApp } from "./server-screen.js";
import { claudeStarts, sessionRow } from "./session-screen.js";
import { sidebarTaskRow } from "./sidebar-screen.js";
import { expectTerminalText, focusTerminal } from "./terminal-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";

const PROMPT = "Fix the login page";
const RENAMED = "Fix the sign-in page";
const OTHER = "Write the docs";
const SENTENCE = "Throttle by key.";
const LONGER_THAN_THE_TEST_SECONDS = 100;
const REFUSED = 1;
const MISTYPED = 2;

const folders: string[] = [];

let slowGit: SlowGit | null = null;

test.afterEach(() => {
  if (slowGit !== null) {
    hardKill(slowGit.pids());
    slowGit = null;
  }
  cleanCreatedTasks();
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

function newRepo(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-e2e-")));
  folders.push(folder);
  return createGitRepo(join(folder, "storefront"));
}

test("a repo and a task come from a terminal, and the app follows without being touched", async () => {
  const repo = newRepo();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(
        page.getByRole("link", { name: /^New task/u }).first(),
      ).toBeVisible();

      const added = await runCommand("repo", "add", repo);
      expect(added).toMatchObject({ exit: 0, err: "" });
      expect((await runCommand("repo", "list")).out).toContain("storefront");

      const started = await runCommand(
        "task",
        "new",
        PROMPT,
        "--repo",
        "storefront",
      );
      expect(started).toMatchObject({ exit: 0, err: "" });
      await expect(sidebarTaskRow(page, PROMPT)).toBeVisible();

      await expect.poll(() => claudeStarts().length).toBe(1);
      expect(claudeStarts()[0]?.args.at(-1)).toBe(PROMPT);
      await expect
        .poll(async () => (await runCommand("session", "screen", PROMPT)).out)
        .toContain("fake claude echo");

      await runCommand("task", "rename", PROMPT, RENAMED);
      await expect(sidebarTaskRow(page, RENAMED)).toBeVisible();
      await expect(sidebarTaskRow(page, PROMPT)).toHaveCount(0);

      const archived = await runCommand("task", "archive", RENAMED);
      expect(archived.out).toContain("Undo: verdikt task restore");
      await expect(sidebarTaskRow(page, RENAMED)).toHaveCount(0);

      const gone = await runCommand("task", "show", "sign-in");
      expect(gone.exit).toBe(REFUSED);
      expect(gone.err).toContain(RENAMED);
    },
    { env: fakeClaude() },
  );
});

test("a message sent from a terminal reaches the session that is open in the app", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openNewTask(app, page);
      await addGitRepository(app, page, newRepo());
      const { sessionId } = await submitSession(page, PROMPT);
      await expectTerminalText(page, "fake claude echo");

      await focusTerminal(page);
      await page.keyboard.type("bracketed");
      await page.keyboard.press("Enter");
      await expectTerminalText(page, "bracketed:on");
      const sent = await runCommand(
        "session",
        "send",
        sessionId,
        "look at the tests too",
      );
      expect(sent).toMatchObject({ exit: 0, err: "" });
      await expectTerminalText(page, "echo:look at the tests too");

      await expect
        .poll(
          async () => (await runCommand("session", "screen", sessionId)).out,
        )
        .toContain("echo:look at the tests too");
    },
    { env: fakeClaude() },
  );
});

test("what a command writes shows while the worktree of another task is still being made", async () => {
  const git = installSlowGit(
    test.info().outputPath(),
    LONGER_THAN_THE_TEST_SECONDS,
    "add",
    { armed: false },
  );
  slowGit = git;
  const env = fakeClaude();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { taskId, taskFolder } = await createTask(app, page, PROMPT);
      writeTaskDocument(taskFolder, "plan.md", `# The plan\n\n${SENTENCE}\n`);
      await expect
        .poll(
          async () =>
            (await runCommand("document", "list", "--task", taskId)).out,
        )
        .toContain("plan.md");
      git.arm();
      await openNewTask(app, page);
      await submitSession(page, OTHER);
      await expect.poll(() => git.started()).toBe(true);
      await openTaskWork(page, taskId);
      await openDocument(page, "plan.md");

      const added = await runCommand(
        "comment",
        "add",
        "plan.md",
        "Which key?",
        "--quote",
        SENTENCE,
        "--task",
        taskId,
      );
      expect(added).toMatchObject({ exit: 0, err: "" });
      await expect(
        page.getByRole("button", { name: "1 comment on this passage" }),
      ).toBeVisible();
      await runCommand("task", "rename", taskId, RENAMED);
      await expect(sidebarTaskRow(page, RENAMED)).toBeVisible();

      await expect(sidebarTaskRow(page, OTHER)).toBeVisible();
      expect(git.finished()).toBe(false);
    },
    { env: { ...env, PATH: `${git.bin}:${env.PATH ?? ""}` } },
  );
});

test("a document leaves on the output as it is written, and a destroying command needs its --yes", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const { taskId, taskFolder } = await createTask(app, page, PROMPT);

    const read = await runCommand(
      "document",
      "read",
      "task.md",
      "--task",
      taskId,
    );
    expect(read.out).toBe(readFileSync(join(taskFolder, "task.md"), "utf8"));

    const notes = join(taskFolder, "notes.md");
    writeFileSync(notes, "# Notes\n");
    const remove = ["document", "delete", "notes.md", "--task", taskId];
    await expect
      .poll(
        async () =>
          (await runCommand("document", "list", "--task", taskId)).out,
      )
      .toContain("notes.md");
    const refused = await runCommand(...remove);
    expect(refused.exit).toBe(2);
    expect(refused.err).toContain("--yes");
    expect(existsSync(notes)).toBe(true);
    expect(await runCommand(...remove, "--yes")).toMatchObject({
      exit: 0,
      err: "",
    });
    expect(existsSync(notes)).toBe(false);
  });
});

test("a task started once the window is closed runs its agent, and the window finds it there", async () => {
  test.skip(process.platform !== "darwin", "closing the window quits the app");
  const repo = newRepo();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const closed = await app.firstWindow();
      await expect(
        closed.getByRole("link", { name: /^New task/u }).first(),
      ).toBeVisible();
      await runCommand("repo", "add", repo);
      await closed.close();

      const started = await runCommand(
        "task",
        "new",
        PROMPT,
        "--repo",
        "storefront",
      );
      expect(started).toMatchObject({ exit: 0, err: "" });
      await expect.poll(() => claudeStarts().length).toBe(1);
      await expect
        .poll(async () => (await runCommand("session", "screen", PROMPT)).out)
        .toContain("fake claude echo");

      const opened = app.waitForEvent("window");
      expect(await runCommand("app", "show", PROMPT)).toMatchObject({
        exit: 0,
      });
      const page = await opened;
      await sidebarTaskRow(page, PROMPT).click();
      await sessionRow(page, PROMPT).click();
      await expectTerminalText(page, "fake claude echo");
      expect(claudeStarts()).toHaveLength(1);
    },
    { env: fakeClaude() },
  );
});

test("a personal task is shown to the organization, then its documents have a link", async () => {
  const repo = newRepo();
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await connectedApp(app, "light");
      await runCommand("repo", "add", repo);
      await runCommand("task", "new", PROMPT, "--repo", "storefront");
      await expect
        .poll(async () => (await runCommand("task", "show", PROMPT)).out)
        .toContain("task.md");

      const link = ["document", "link", "task.md", "--task", PROMPT];
      const personal = await runCommand(...link);
      expect(personal.exit).toBe(1);
      expect(personal.err).toContain("verdikt task move-to-organization");

      const move = ["task", "move-to-organization", PROMPT];
      expect((await runCommand(...move)).err).toContain("--yes");
      expect(await runCommand(...move, "--yes")).toMatchObject({
        exit: 0,
        err: "",
      });

      const shared = await runCommand(...link);
      expect(shared).toMatchObject({ exit: 0, err: "" });
      expect(shared.out).toContain("task.md");
      const sharing = await runCommand("document", "sharing", "--task", PROMPT);
      expect(sharing.out).toContain("gets every document");
    },
    { env: { ...server.env, ...fakeClaude() } },
  );
});

test("the tasks of the members are read like one's own, picked up and put down", async () => {
  const repo = newRepo();
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await openBoard(await connectedApp(app, "light"));

      const board = await runCommand("task", "board");
      expect(board).toMatchObject({ exit: 0, err: "" });
      const {
        members,
        cards,
      }: {
        members: { id: string; you: boolean }[];
        cards: { taskId: string; memberId: string }[];
      } = Object(await commandData("task", "board"));
      const you = members.find((member) => member.you)?.id;
      const theirs =
        cards.find(({ memberId }) => memberId !== you)?.taskId ?? "";

      const shown = await runCommand("task", "show", theirs);
      expect(shown).toMatchObject({ exit: 0, err: "" });
      expect(shown.out).toContain("plan.md");
      const read = await runCommand(
        "document",
        "read",
        "plan.md",
        "--task",
        theirs,
      );
      expect(read.out).toContain("# Plan");

      const listed = await runCommand("document", "list", "--task", theirs);
      expect(listed.out).toContain("plan.md");
      const pickedUp = await runCommand("task", "pick-up", theirs);
      expect(pickedUp.exit).toBe(MISTYPED);
      expect(pickedUp.err).toContain("--repo");

      await runCommand("repo", "add", repo);
      expect(
        await runCommand("task", "pick-up", theirs, "--repo", "storefront"),
      ).toMatchObject({ exit: 0, err: "" });
      expect((await runCommand("task", "show", theirs)).out).toContain(
        "storefront",
      );
      expect(await runCommand("task", "put-down", theirs)).toMatchObject({
        exit: 0,
        err: "",
      });
    },
    { env: { ...server.env, VERDIKT_FAKE_TEAM: "60" } },
  );
});
