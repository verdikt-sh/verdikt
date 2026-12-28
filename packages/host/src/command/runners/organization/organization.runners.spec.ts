import type { Actor } from "@repo/host/command/actor";
import {
  bootBesideAServer,
  bootConnected,
  CONNECT,
  type ConnectedBed,
  MEMBER_PASSWORD,
} from "@repo/host/test/connected-commands";
import { afterEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000f001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000f001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };

describe("the commands of an organization, its members and its devices", () => {
  let connected: ConnectedBed;

  afterEach(async () => {
    const { errors } = connected.bed;
    await connected.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("connects with a password typed out of sight, checks the server, and leaves", async () => {
    connected = await bootBesideAServer();
    const { bed } = connected;
    await expect(bed.run(["organization", "list"])).resolves.toMatchObject({
      out: expect.stringContaining("Connected to no organization"),
    });
    const made = await bed.run([...CONNECT], {
      tty: true,
      answer: MEMBER_PASSWORD,
    });
    expect(made).toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Connected to "Northwind" \(\w{4}\)\. Undo: verdikt organization disconnect \w{4}$/u,
      ),
      asked: ["Password: "],
    });
    expect(JSON.stringify(made.frames)).not.toContain(MEMBER_PASSWORD);
    await expect(bed.run(["organization", "list"])).resolves.toMatchObject({
      out: expect.stringMatching(
        /Northwind\s+verdikt\.northwind\.dev\s+alex@northwind\.dev\s+admin/u,
      ),
    });
    await expect(
      bed.run(["organization", "check", "northwind"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'The server of "Northwind" answers.',
    });
    await expect(
      bed.run(["organization", "disconnect", "northwind"], { tty: true }),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["organization", "disconnect", "northwind", "--yes"]),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("refuses a wrong password in words", async () => {
    connected = await bootBesideAServer();
    await expect(
      connected.bed.run([...CONNECT], { stdin: "not-this-one" }),
    ).resolves.toMatchObject({ exit: 1, out: "" });
  });

  it("joins with an invitation, and forgets one that waits", async () => {
    connected = await bootBesideAServer();
    const { bed } = connected;
    const link = "https://verdikt.northwind.dev/invite/invitation";
    await expect(
      bed.run(["organization", "join", link]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("--email"),
    });
    await expect(bed.run(["organization", "join"])).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("No link waits"),
    });
    await expect(
      bed.run(["organization", "join", "--cancel"]),
    ).resolves.toMatchObject({ exit: 0, out: "Forgot the link that waited." });
    await expect(
      bed.run(
        [
          "organization",
          "join",
          link,
          "--email",
          "sam@northwind.dev",
          "--name",
          "Sam",
        ],
        { stdin: "a-long-password" },
      ),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Joined "Northwind"\. Undo: verdikt organization disconnect \w{4}$/u,
      ),
    });
  });

  it("takes a task back from the organization, asking an agent's person with what goes", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    const share = ["task", "move-to-organization", "f001"];
    await expect(bed.run(share)).resolves.toMatchObject({
      exit: 2,
      err: expect.stringMatching(/^Its members can read and copy it/u),
    });
    await expect(bed.run([...share, "--yes"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /to Northwind\. Take it back: verdikt task move-to-personal f001$/u,
      ),
    });
    const back = ["task", "move-to-personal", "f001"];

    const asked = await bed.run(back, { actor: AGENT });
    expect(asked).toMatchObject({ exit: 3, out: "" });
    expect(bed.questions.open()).toMatchObject([
      {
        action: "take back from the organization the task",
        subjects: ['"Fix the login"'],
        cannotUndo: true,
        details: [
          expect.stringMatching(
            /^Organization: Northwind\nIf a member picked up this task,/u,
          ),
        ],
      },
    ]);
    await expect(bed.run(back, { tty: true })).resolves.toMatchObject({
      exit: 1,
    });
    await expect(bed.run([...back, "--yes"])).resolves.toMatchObject({
      exit: 0,
      out: 'Moved "Fix the login" (f001) from Northwind to personal. The members no longer see it.',
    });
    await expect(bed.run(["task", "show", "f001"])).resolves.toMatchObject({
      out: expect.stringMatching(/^organization +personal$/mu),
    });
  });

  it("says what a server does with the conversations", async () => {
    connected = await bootConnected();
    await expect(
      connected.bed.run(["organization", "list"]),
    ).resolves.toMatchObject({
      out: expect.stringMatching(/CONVERSATIONS/u),
    });
  });

  it("lists, invites, resets and removes members", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    await expect(bed.run(["member", "list"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(/Thomas Petit\s+thomas@northwind\.dev/u),
    });
    await expect(bed.run(["member", "invite"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^https:\/\/verdikt\.northwind\.dev\/invite\/k7Qm2x9RtVbA4nLp\n.*verdikt member revoke-link invitation-1$/u,
      ),
    });
    await expect(
      bed.run(["member", "reset-link", "thomas"]),
    ).resolves.toMatchObject({ out: expect.stringContaining("/reset/") });
    await expect(
      bed.run(["member", "revoke-link", "invitation-1", "--yes"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["member", "rename-me", "Alexandra"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["member", "remove", "Thomas Petit", "--yes"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Removed "Thomas Petit". Devices signed out: 2.',
    });
    await expect(
      bed.run(["member", "remove", "nobody", "--yes"]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(bed.run(["device", "list"])).resolves.toMatchObject({
      exit: 0,
    });
  });

  it("asks the person before an agent gets a link that lets somebody in", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await expect(
      bed.run(["member", "invite"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3, out: "" });
    await expect(
      bed.run(["member", "list"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("says how the sync stands, and asks for one", async () => {
    connected = await bootBesideAServer();
    const { bed } = connected;
    await expect(bed.run(["sync", "status"])).resolves.toMatchObject({
      out: expect.stringContaining("nothing leaves this device"),
    });
    await expect(bed.run(["sync", "now"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("nothing to sync"),
    });
    await bed.run([...CONNECT], { stdin: MEMBER_PASSWORD });
    await expect(bed.run(["sync", "now"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("verdikt sync status"),
    });
  });
});
