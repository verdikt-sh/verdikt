import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import {
  fakeToolDiskOf,
  PERSONAL_TOOLS,
} from "@repo/core/test-utils/tool-testing";
import type { Actor } from "@repo/host/command/actor";
import { COMMAND_ROOT } from "@repo/host/test/command-testing";
import {
  bootBesideAServer,
  bootConnected,
  CONNECT,
  type ConnectedBed,
  MEMBER_PASSWORD,
  attachedOrgIdOf,
} from "@repo/host/test/connected-commands";
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000f001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000f001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const MINE = "0190a3c2-7b1e-7c00-8000-00000000f002";
const MINE_SESSION = "0190a3c2-7b1e-7c00-9000-00000000f002";
const ORG_TASK = "0190a3c2-7b1e-7c00-8000-00000000f003";
const ORG_AGENT: Actor = {
  kind: "session",
  taskId: ORG_TASK,
  sessionId: "0190a3c2-7b1e-7c00-9000-00000000f003",
};
const NOTES = "# Take notes.\n";
const VALUE = "npm_0123456789abcdef";
const REVIEW = ["steps:", "  - id: review", "    ask: Ship it?", ""].join("\n");

describe("the commands of an organization, its members and its devices", () => {
  let connected: ConnectedBed;

  async function agentOfTheOrganization(): Promise<void> {
    const { bed } = connected;
    await bed.createTask({
      id: ORG_TASK,
      sessionId: ORG_AGENT.kind === "session" ? ORG_AGENT.sessionId : "",
      prompt: "Rate limit the API",
      orgId: await attachedOrgIdOf(bed),
    });
  }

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

  it("marks each archived task with its organization", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await bed.createTask({
      id: MINE,
      sessionId: MINE_SESSION,
      prompt: "Write the docs",
    });
    await bed.run(["task", "move-to-organization", "f001", "--yes"]);
    await bed.run(["task", "archive", "f001"]);
    await bed.run(["task", "archive", "f002"]);

    const { out } = await bed.run(["task", "list", "--archived"]);

    expect(out).toMatch(/^ID +KIND +TITLE +ORGANIZATION +IN /mu);
    expect(out).toMatch(/^f001 +task +Fix the login +Northwind /mu);
    expect(out).toMatch(/^f002 +task +Write the docs +personal /mu);
    await agentOfTheOrganization();
    const ofTheAgent = await bed.run(["task", "list", "--archived"], {
      actor: ORG_AGENT,
    });
    expect(ofTheAgent).toMatchObject({
      exit: 0,
      out: expect.stringMatching(/^f001 +task +Fix the login /mu),
    });
    expect(ofTheAgent.out).not.toContain("Write the docs");
  });

  it("marks each automation of archived runs with its organization", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "review", text: REVIEW },
    ]);
    const archivedRunOf = async (name: string, organization: string) => {
      await bed.run([
        "automation",
        "create",
        name,
        "review",
        "0 8 * * 1-5",
        "--organization",
        organization,
      ]);
      await bed.run(["automation", "run", name]);
      const taskId = await vi.waitFor(async () => {
        const { out } = await bed.run(["automation", "runs", name, "--json"]);
        const {
          occurrences,
        }: { occurrences: { task: { id: string } | null }[] } = JSON.parse(out);
        const id = occurrences[0]?.task?.id;
        if (id === undefined) {
          throw new Error("the run has no task yet");
        }
        return id;
      });
      await bed.run(["task", "archive", taskId]);
    };
    await archivedRunOf("Client report", "northwind");
    await archivedRunOf("Own report", "personal");

    const { out } = await bed.run(["automation", "archived"]);

    expect(out).toMatch(/^\w+ +Client report +1 +\S+ +no +Northwind /mu);
    expect(out).toMatch(/^\w+ +Own report +1 +\S+ +no +personal /mu);
    await agentOfTheOrganization();
    const ofTheAgent = await bed.run(["automation", "archived"], {
      actor: ORG_AGENT,
    });
    expect(ofTheAgent).toMatchObject({
      exit: 0,
      out: expect.stringContaining("Client report"),
    });
    expect(ofTheAgent.out).not.toContain("Own report");
  });

  it("marks each tool call with its organization, reading every one at once", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    fakeToolDiskOf(bed.app).put(`${PERSONAL_TOOLS}/notes.py`, NOTES);
    await bed.run(["preference", "set", "current-organization", "none"]);
    await bed.run(["tool", "run", "--trust", "notes"]);
    await bed.run(["preference", "set", "current-organization", "northwind"]);
    await bed.run(["tool", "run", "--trust", "notes"]);
    const lastCalls = vi.spyOn(bed.services.tools, "lastCalls");

    const { out } = await bed.run(["tool", "calls"]);

    expect(out).toMatch(/^ID +TOOL +STATE +BY +ORGANIZATION +AT$/mu);
    expect(out).toMatch(/^\w+ +notes +.+ +you +Northwind /mu);
    expect(out).toMatch(/^\w+ +notes +.+ +you +personal /mu);
    expect(lastCalls).toHaveBeenCalledOnce();
    await agentOfTheOrganization();
    const ofTheAgent = await bed.run(["tool", "calls", "--json"], {
      actor: ORG_AGENT,
    });
    expect(ofTheAgent.exit).toBe(0);
    const { calls }: { calls: { orgId: string | null }[] } = JSON.parse(
      ofTheAgent.out,
    );
    expect(calls.map(({ orgId }) => orgId)).toEqual([
      await attachedOrgIdOf(bed),
    ]);
  });

  it("waits for a call of an organization other than the one shown", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    fakeToolDiskOf(bed.app).put(`${PERSONAL_TOOLS}/notes.py`, NOTES);
    await bed.run(["preference", "set", "current-organization", "northwind"]);
    await bed.run(["tool", "run", "--trust", "notes"]);
    const { out } = await bed.run(["tool", "calls", "--json"]);
    const {
      calls: [call],
    }: { calls: { id: string }[] } = JSON.parse(out);
    await bed.run(["preference", "set", "current-organization", "none"]);

    await expect(
      bed.run(["tool", "wait", call?.id ?? ""]),
    ).resolves.toMatchObject({
      out: expect.stringContaining("notes: failed, not-started."),
    });
    await expect(
      bed.run(["tool", "wait", "0190a3c2-7b1e-7c00-8000-00000000dead"]),
    ).resolves.toMatchObject({
      err: expect.stringContaining("This call is no longer kept."),
    });
  });

  it("keeps a secret for the organization shown or the one named, and lists each with its own", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    await bed.run(["preference", "set", "current-organization", "northwind"]);
    const set = (name: string, ...argv: string[]) =>
      bed.run(["secret", "set", name, "--stdin", ...argv], { stdin: VALUE });

    await expect(set("NPM_TOKEN")).resolves.toMatchObject({
      exit: 0,
      out: 'Set "NPM_TOKEN". Undo: verdikt secret delete NPM_TOKEN\nEvery flow may use it.\nOrganization: Northwind',
    });
    await expect(
      set("SLACK_TOKEN", "--organization", "personal"),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Set "SLACK_TOKEN". Undo: verdikt secret delete SLACK_TOKEN --organization personal\nEvery flow may use it.\nOrganization: personal',
    });

    const { out } = await bed.run(["secret", "list"]);

    expect(out).toMatch(/^SECRET +ORGANIZATION +FOR /mu);
    expect(out).toMatch(/^NPM_TOKEN +Northwind +every flow/mu);
    expect(out).toMatch(/^SLACK_TOKEN +personal +every flow/mu);
    await expect(
      bed.run(["secret", "delete", "SLACK_TOKEN", "--yes"]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run([
        "secret",
        "delete",
        "SLACK_TOKEN",
        "--organization",
        "personal",
        "--yes",
      ]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Deleted "SLACK_TOKEN".\nOrganization: personal',
    });
  });

  it("keeps a secret for every organization with --organization all, and lists it as such", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    await bed.run(["preference", "set", "current-organization", "northwind"]);

    await expect(
      bed.run(
        ["secret", "set", "NPM_TOKEN", "--stdin", "--organization", "all"],
        {
          stdin: VALUE,
        },
      ),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Set "NPM_TOKEN". Undo: verdikt secret delete NPM_TOKEN --organization all\nEvery flow may use it.\nOrganization: all organizations',
    });
    const { out } = await bed.run(["secret", "list"]);
    expect(out).toMatch(/^NPM_TOKEN +all organizations +every flow/mu);
    await expect(
      bed.run(["secret", "delete", "NPM_TOKEN", "--yes"]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run([
        "secret",
        "delete",
        "NPM_TOKEN",
        "--organization",
        "all",
        "--yes",
      ]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Deleted "NPM_TOKEN".\nOrganization: all organizations',
    });
  });

  it("refuses --organization all while an organization is named all, and names it by its id", async () => {
    connected = await bootBesideAServer();
    const { bed } = connected;
    await connected.serve({ organisation: "All" });
    await bed.run([...CONNECT], { stdin: MEMBER_PASSWORD });
    const orgId = await attachedOrgIdOf(bed);

    await expect(
      bed.run(
        ["secret", "set", "NPM_TOKEN", "--stdin", "--organization", "all"],
        { stdin: VALUE },
      ),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining(
        `An organization is named "All", so all is unclear. Name it by its id: --organization ${orgId}`,
      ),
    });
    await expect(
      bed.run(
        ["secret", "set", "NPM_TOKEN", "--stdin", "--organization", orgId],
        { stdin: VALUE },
      ),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("has an agent reach the secrets of its task's organization only", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await bed.run(["task", "move-to-organization", "f001", "--yes"]);
    await bed.run(["preference", "set", "current-organization", "none"]);
    await bed.run(["secret", "set", "OWN_TOKEN", "--stdin"], { stdin: VALUE });
    await bed.run(
      ["secret", "set", "NPM_TOKEN", "--stdin", "--organization", "northwind"],
      { stdin: VALUE },
    );

    const { out } = await bed.run(["secret", "list"], { actor: AGENT });

    expect(out).toMatch(/^NPM_TOKEN /mu);
    expect(out).not.toContain("OWN_TOKEN");
    expect(out).not.toContain("ORGANIZATION");
    for (const organization of ["personal", "all"]) {
      await expect(
        bed.run(
          ["secret", "set", "OWN_TOKEN", "--organization", organization],
          {
            actor: AGENT,
          },
        ),
      ).resolves.toMatchObject({
        exit: 2,
        err: expect.stringContaining("Leave --organization out."),
      });
    }
  });

  it("lists to an agent the common secrets its task's organization keeps none of, and adds one that wins over a common one", async () => {
    connected = await bootConnected();
    const { bed } = connected;
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await bed.run(["task", "move-to-organization", "f001", "--yes"]);
    for (const [name, organization] of [
      ["NPM_TOKEN", "northwind"],
      ["NPM_TOKEN", "all"],
      ["SLACK_TOKEN", "all"],
    ] as const) {
      await bed.run(
        ["secret", "set", name, "--stdin", "--organization", organization],
        { stdin: VALUE },
      );
    }

    const listed = await bed.run(["secret", "list"], { actor: AGENT });

    expect(listed.out).toMatch(/^SECRET +ORGANIZATION +FOR/mu);
    expect(
      listed.out.match(/^NPM_TOKEN +Northwind +every flow/gmu),
    ).toHaveLength(1);
    expect(listed.out).toMatch(/^SLACK_TOKEN +all organizations +every flow/mu);
    expect(listed.out).not.toContain(VALUE.slice(-4));
    const asJson = await bed.run(["secret", "list", "--json"], {
      actor: AGENT,
    });
    expect(JSON.stringify(asJson.frames)).not.toContain(VALUE.slice(-4));

    await expect(
      bed.run(["secret", "set", "SLACK_TOKEN"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    const [question] = bed.questions.open();
    const wins =
      "This task will use it instead of the one kept for all organizations.";
    expect(question?.details.join(" ")).toContain(wins);
    expect(question?.details.join(" ")).not.toContain("replaces");
    const answered = await bed.run(
      ["question", "answer", question?.id ?? "", "yes"],
      { tty: true, answer: VALUE },
    );
    expect(answered).toMatchObject({ exit: 0 });
    expect(answered.out).toContain(wins);
    expect(answered.out).not.toContain("Replaced");
    const after = await bed.run(["secret", "list"], { actor: AGENT });
    expect(after.out).toMatch(/^SLACK_TOKEN +every flow/mu);
    expect(after.out).not.toContain("ORGANIZATION");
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
      orgId: await attachedOrgIdOf(bed),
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
