import { ConversationDownloadService } from "@repo/core/modules/conversation-download/conversation-download.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-00000000a002";
const OTHER_SESSION = "0190a3c2-7b1e-7c00-9000-00000000c002";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };

describe("the session commands", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await bed.createTask({
      id: OTHER_TASK,
      sessionId: OTHER_SESSION,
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

  function waitsForAnAnswer(): Promise<unknown> {
    return bed.app.get(SessionService).awaitPerson({
      taskId: OTHER_TASK,
      sessionId: OTHER_SESSION,
      questionId: "question-1",
      request: "wants to run a command",
    });
  }

  it("lists the sessions of every task, or of one", async () => {
    const every = await bed.run(["session", "list"]);
    expect(every.out).toMatch(/^SESSION +TITLE +STATE +DOING +TASK/u);
    expect(every.out).toContain("c002");

    const one = await bed.run(["session", "list", "--task", "a001"]);
    expect(one.out).toContain("c001");
    expect(one.out).not.toContain("c002");
  });

  it("gives the sessions of the task when a task is named in place of a session", async () => {
    await bed.run(["session", "rename", "c002", "Draft"]);
    await expect(
      bed.run(["session", "screen", "Write the docs"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: '"Write the docs" is a task. Name one of its sessions:\n  c002  Draft\nTry: verdikt session list --task a002',
    });
  });

  it("starts a session in the agent's own task, with its prompt", async () => {
    await expect(
      bed.run(["session", "new", "Review it"], { actor: AGENT }),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining('in "Fix the login" (a001)'),
    });
    const listed = await bed.run(["session", "list", "--task", "a001"]);
    expect(listed.out).toContain("Review it");
  });

  it("marks a session unread, shows it, and clears the mark", async () => {
    await bed.run(["session", "mark-unread", "c001"]);
    await expect(
      bed.run(["session", "list", "--task", "a001"]),
    ).resolves.toMatchObject({ out: expect.stringMatching(/ unread /u) });

    await bed.run(["session", "mark-read", "c001"]);
    await expect(
      bed.run(["session", "list", "--task", "a001"]),
    ).resolves.toMatchObject({ out: expect.stringMatching(/ idle /u) });
  });

  it("types nothing in a session that is off or archived, and says what to run first", async () => {
    await bed.run(["session", "off", "c002"]);
    await expect(
      bed.run(["session", "send", "c002", "hello"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt session on c002"),
    });

    await bed.run(["session", "archive", "c002"]);
    await expect(
      bed.run(["session", "press", "c002", "1"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt session restore c002"),
    });
  });

  it("starts the agent of a session that is on before it sends a message", async () => {
    const sessions = bed.app.get(SessionService);
    const started = vi.spyOn(sessions, "taskToStart");
    vi.spyOn(sessions.typing(), "typeInto").mockResolvedValue("typed");
    await expect(
      bed.run(["session", "send", "c002", "hello"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(/^Sent the message to "Write the docs"/u),
    });
    expect(started).toHaveBeenCalledWith(OTHER_SESSION);
  });

  it("says that a session turned off while one waits is off, never that it replied", async () => {
    const typed = vi
      .spyOn(bed.app.get(SessionService).typing(), "typeInto")
      .mockResolvedValue("typed");
    const following = bed.run(["session", "send", "c002", "hello", "--wait"]);
    await vi.waitFor(() => {
      expect(typed).toHaveBeenCalled();
    });
    await bed.run(["session", "off", "c002"]);
    const { exit, out, err } = await following;
    expect(err).toContain('Sent the message to "Write the docs"');
    expect(out).toMatch(/is off|it was turned off/u);
    expect(exit).toBe(1);
  });

  it("says how to start the agent of a session that has none ready", async () => {
    await expect(
      bed.run(["session", "interrupt", "c002"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: "The session has no agent ready to be typed in.\nTry: verdikt session on c002",
    });
  });

  it("puts the conversation about a flow away whole", async () => {
    const written = await bed.run(["flow", "write", "release", "Build it"]);
    const [, task = ""] = /task archive (\w+)/u.exec(written.out) ?? [];
    const listed = await bed.run(["session", "list", "--task", task]);
    const [, session = ""] = /^(\w{4,}) .*release/mu.exec(listed.out) ?? [];
    await expect(
      bed.run(["session", "archive", session]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(`verdikt task archive ${task}`),
    });
  });

  it("sends no message to a session that waits for an answer: it would answer it", async () => {
    await waitsForAnAnswer();

    await expect(
      bed.run(["session", "send", "c002", "hello"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt session press c002 <key>"),
    });
  });

  it("lets no agent type in its own session, run a command in another, or change its rights", async () => {
    const as = { actor: AGENT };
    await expect(
      bed.run(["session", "send", "c001", "hello"], as),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("your own session"),
    });
    for (const text of ["/clear", "!rm -rf .", " /clear"]) {
      await expect(
        bed.run(["session", "send", "c002", text], as),
      ).resolves.toMatchObject({
        exit: 1,
        err: expect.stringContaining("Only the user sends one"),
      });
    }
    await expect(
      bed.run(["session", "press", "c002", "shift+tab"], as),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("Only the user presses it"),
    });
  });

  it("shows the keys and what the session waits for, and never answers another request on that yes", async () => {
    const sessions = bed.app.get(SessionService);
    const rightsOf = sessions.rightsOf.bind(sessions);
    let id = 1;
    vi.spyOn(sessions, "rightsOf").mockImplementation(async (sessionId) => {
      const rights = await rightsOf(sessionId);
      return (
        rights &&
        Object.assign(Object.create(rights), {
          awaited: [{ id, request: "Bash: ls" }],
        })
      );
    });
    const running = bed.run(["session", "press", "c002", "1"], {
      actor: AGENT,
    });
    await vi.waitFor(() => {
      expect(bed.questions.open()).toHaveLength(1);
    });
    const [question] = bed.questions.open();
    expect(question?.details.join("\n")).toContain(
      "Keys: 1\nIt waits for: Bash: ls",
    );
    id = 2;
    await bed.questions.answer(question?.id ?? "", {
      allowed: true,
      hidden: null,
      settled: false,
      published: null,
    });
    await expect(running).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("changed since. Nothing was done."),
    });
  });

  it.each([
    ["nope", 'Verdikt does not know the model "nope". It knows: '],
    ["opuss", 'Did you mean "opus"?'],
  ])("warns about a model it does not know: %s", async (model, said) => {
    const ran = await bed.run(["session", "new", "Look", "--model", model], {
      actor: AGENT,
    });
    expect(ran.exit).toBe(0);
    expect(ran.err).toContain(said);
    const known = await bed.run(["session", "new", "Look", "--model", "opus"], {
      actor: AGENT,
    });
    expect(known.err).toBe("");
  });

  it("names the keys there are when it does not know one", async () => {
    await expect(
      bed.run(["session", "press", "c002", "F5"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("1, 2, 3, 4, 5, 6, 7, 8, 9, Enter"),
    });
  });

  it("restores an archived session by its title, still off", async () => {
    await bed.run(["session", "archive", "c002"]);

    await expect(
      bed.run(["session", "restore", "Write the docs"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("still off"),
    });
  });

  it("prints what was said in a session of an archived task, once it is on this device", async () => {
    await bed.run(["task", "archive", "a001"]);
    const line = ["session", "conversation", "c001", "--task", "a001"];
    await expect(bed.run(line)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt session download c001 --task a001"),
    });

    const download = vi.spyOn(
      bed.app.get(ConversationDownloadService),
      "download",
    );
    download.mockResolvedValueOnce("server-away");
    const fetch = ["session", "download", "c001", "--task", "a001"];
    await expect(bed.run(fetch)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("the server does not answer"),
    });
    download.mockResolvedValueOnce("downloaded");
    await expect(bed.run(fetch)).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(
        "verdikt session conversation c001 --task a001",
      ),
    });

    vi.spyOn(bed.services.sessions, "conversationOf").mockResolvedValue({
      whole: true,
      messages: [
        { from: "user", text: "Fix it" },
        { from: "assistant", text: "Done." },
      ],
    });
    await expect(bed.run(line)).resolves.toMatchObject({
      exit: 0,
      out: "You:\nFix it\n\nAgent:\nDone.",
    });
  });

  it("says when a session has no screen yet, and prints what every agent is told", async () => {
    await expect(bed.run(["session", "screen", "c001"])).resolves.toMatchObject(
      {
        exit: 0,
        out: '"Fix the login" has no screen yet.',
      },
    );
    await expect(bed.run(["session", "instruction"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Verdikt"),
    });
  });
});
