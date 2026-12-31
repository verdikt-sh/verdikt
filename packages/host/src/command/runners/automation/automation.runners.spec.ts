import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  type FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const SECRET = "xoxb-planted-command-secret-6604";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const OPEN_KEYCHAIN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};
const TOOL_START = {
  kind: "tool" as const,
  tool: { level: "personal" as const, name: "ready-tickets" },
  values: { team: "platform" },
  whose: { kind: "chosen" as const, people: ["u1"] },
  fills: { inputs: {}, launchText: null },
  everyMinutes: 5,
};
const REPORT = [
  "inputs:",
  "  client: { type: text, required: true, label: Client }",
  "  token: { type: text, secret: true }",
  "steps:",
  "  - id: review",
  "    ask: Send the report?",
  "",
].join("\n");
const FETCH = [
  "steps:",
  "  - id: fetch",
  "    run: ./scripts/fetch.sh",
  "",
].join("\n");

describe("the automation commands", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands({ cipher: OPEN_KEYCHAIN });
    const disk = fakeFlowDiskOf(bed.app);
    disk.put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "report", text: REPORT },
      { name: "fetch", text: FETCH },
    ]);
    disk.putScripts(COMMAND_ROOT, {
      "scripts/fetch.sh": "#!/bin/sh\necho fetch\n",
    });
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Work" });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  function create(...more: string[]) {
    return bed.run([
      "automation",
      "create",
      "Client report",
      "report",
      "0 8 * * 1-5",
      "--input",
      "client=acme",
      ...more,
    ]);
  }

  async function shown(name = "Client report") {
    const { out } = await bed.run(["automation", "show", name, "--json"]);
    const detail: {
      automation: { id: string; enabled: boolean; cron: string; name: string };
      inputs: Record<string, string>;
      secretInputs: { name: string; kept: boolean }[];
    } = JSON.parse(out);
    return detail;
  }

  async function fetchEveryHour(): Promise<void> {
    await bed.run(["flow", "trust", "fetch", "--yes"], { tty: true });
    await expect(
      bed.run(["automation", "create", "Fetch", "fetch", "0 * * * *"]),
    ).resolves.toMatchObject({ exit: 0 });
  }

  it("creates one, says when it runs and where its flow asks, and lists it", async () => {
    const created = await create("--input", `token=${SECRET}`);

    expect(created).toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Created "Client report" \((\w{4})\): it starts report in platform\. Next run: \d{4}-\d\d-\d\d 08:00, if Verdikt is open\. The flow asks a question at step 1: each run waits for you there\. Undo: verdikt automation delete \1$/u,
      ),
    });
    const { out } = await bed.run(["automation", "list"]);
    expect(out).toMatch(/^\w{4} +Client report +on +report +0 8 \* \* 1-5/mu);
    const show = await bed.run(["automation", "show", "Client report"]);
    expect(show.out).toMatch(/^input client +acme$/mu);
    expect(show.out).toMatch(/^input token +secret, kept$/mu);
    expect(created.out + out + show.out).not.toContain(SECRET);
  });

  it("saves nothing that cannot run, and says what to write", async () => {
    const refused = await bed.run([
      "automation",
      "create",
      "Broken",
      "report",
      "0 25 * * *",
    ]);
    expect(refused).toMatchObject({ exit: 1 });
    expect(refused.err).toContain("Nothing was saved.");
    expect(refused.err).toContain("It needs --input client=<value>.");
    expect(refused.err).toContain(
      '"25" is not a valid hour: it goes from 0 to 23.',
    );

    await expect(
      bed.run(["automation", "create", "Fetch", "fetch", "0 * * * *"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt flow trust fetch"),
    });
    await expect(bed.run(["automation", "list"])).resolves.toMatchObject({
      out: expect.stringContaining("No automation yet."),
    });
  });

  it("changes only what is named, and keeps the secret inputs", async () => {
    await create("--input", `token=${SECRET}`);

    await expect(
      bed.run(["automation", "change", "Client report"]),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(
      bed.run([
        "automation",
        "change",
        "Client report",
        "--name",
        "Weekly report",
        "--cron",
        "0 9 * * 1",
      ]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining('Changed "Weekly report"'),
    });
    await expect(shown("Weekly report")).resolves.toMatchObject({
      automation: { cron: "0 9 * * 1" },
      inputs: { client: "acme" },
      secretInputs: [{ name: "token", kept: true }],
    });
  });

  it("prints one that follows a schedule with its cron alone, as it always did", async () => {
    await create();

    const { automation } = await shown();

    expect(Object.keys(automation).slice(0, 6)).toEqual([
      "id",
      "name",
      "flow",
      "repo",
      "cron",
      "enabled",
    ]);
    expect(automation).toMatchObject({ cron: "0 8 * * 1-5" });
    expect(automation).not.toHaveProperty("starts");
  });

  it("says which tool starts one, keeps it through a change, and drops it for a cron", async () => {
    const [repo] = await bed.app
      .get(RepoService, { strict: false })
      .connected();
    await bed.app.get(AutomationService).create({
      orgId: null,
      agent: null,
      name: "Fix tickets",
      flow: { level: "project", name: "report" },
      repoId: repo?.id ?? "",
      launchText: null,
      inputs: { client: "acme" },
      starts: TOOL_START,
    });

    const { out } = await bed.run(["automation", "list"]);
    expect(out).toMatch(/Fix tickets +on +report +the tool ready-tickets/u);
    const show = await bed.run(["automation", "show", "Fix tickets"]);
    expect(show.out).toMatch(/^starts on +the tool ready-tickets$/mu);
    expect((await shown("Fix tickets")).automation).toMatchObject({
      cron: null,
      starts: TOOL_START,
    });

    const renamed = await bed.run([
      "automation",
      "change",
      "Fix tickets",
      "--name",
      "Tickets",
    ]);
    expect(renamed.out).toContain(
      "It starts on what the tool ready-tickets finds, if Verdikt is open.",
    );
    expect((await shown("Tickets")).automation).toMatchObject({
      starts: TOOL_START,
    });
    await bed.run(["automation", "change", "Tickets", "--cron", "0 9 * * 1"]);
    expect((await shown("Tickets")).automation).toMatchObject({
      cron: "0 9 * * 1",
    });
  });

  it("turns one off and on, and deletes it only once the person said yes", async () => {
    await create();
    await expect(
      bed.run(["automation", "off", "Client report"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Undo: verdikt automation on"),
    });
    expect((await shown()).automation.enabled).toBe(false);
    await expect(
      bed.run(["automation", "on", "Client report"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Next run: "),
    });

    const kept = await bed.run(["automation", "delete", "Client report"], {
      tty: true,
      answer: "n",
    });
    expect(kept.asked.join("\n")).toContain("You cannot undo it.");
    expect((await shown()).automation.name).toBe("Client report");
    await bed.run(["automation", "delete", "Client report", "--yes"]);
    await expect(
      bed.run(["automation", "show", "Client report"]),
    ).resolves.toMatchObject({ exit: 1 });
  });

  it("runs one now, says that its script holds it, and starts it once trusted", async () => {
    await fetchEveryHour();
    fakeFlowDiskOf(bed.app).putScripts(COMMAND_ROOT, {
      "scripts/fetch.sh": "#!/bin/sh\necho changed\n",
    });

    const held = await bed.run(["automation", "run", "Fetch"]);
    expect(held).toMatchObject({
      exit: 3,
      out: expect.stringContaining(
        "not started, scripts to trust: scripts/fetch.sh. Trust them: verdikt automation approve Fetch",
      ),
    });
    const asked = await bed.run(["automation", "approve", "Fetch"], {
      actor: AGENT,
    });
    expect(asked.exit).toBe(3);
    const [question] = bed.questions.open();
    await expect(
      bed.run(["question", "show", question?.id ?? ""]),
    ).resolves.toMatchObject({
      out: expect.stringContaining("echo changed"),
    });

    const approved = await bed.run(["automation", "approve", "Fetch"]);
    expect(approved.exit).toBe(0);
    expect(approved.err).toContain("echo changed");
    const taskId = await vi.waitFor(async () => {
      const { out } = await bed.run(["automation", "runs", "Fetch", "--json"]);
      const {
        occurrences,
      }: { occurrences: { task: { id: string } | null }[] } = JSON.parse(out);
      const id = occurrences[0]?.task?.id;
      if (id === undefined) {
        throw new Error("the run has no task yet");
      }
      return id;
    });
    await expect(bed.run(["task", "show", taskId])).resolves.toMatchObject({
      out: expect.stringMatching(/^automation +Fetch$/mu),
    });
  });

  async function heldByScript(): Promise<void> {
    await fetchEveryHour();
    fakeFlowDiskOf(bed.app).putScripts(COMMAND_ROOT, {
      "scripts/fetch.sh": "#!/bin/sh\necho changed\n",
    });
    await bed.run(["automation", "run", "Fetch"]);
  }

  async function approvalAsked(): Promise<string> {
    await bed.run(["automation", "approve", "Fetch"], { actor: AGENT });
    return bed.questions.open()[0]?.id ?? "";
  }

  async function lastStatus(): Promise<string | undefined> {
    const { out } = await bed.run(["automation", "runs", "Fetch", "--json"]);
    const { occurrences }: { occurrences: { status: string }[] } =
      JSON.parse(out);
    return occurrences[0]?.status;
  }

  it("says the permission of the run it approves, and refuses the yes once it changed", async () => {
    await bed.run(["preference", "set", "permissionMode", "auto"]);
    await heldByScript();
    const id = await approvalAsked();
    expect(bed.questions.open()[0]?.details).toContain("Permission: auto");

    await bed.run(["preference", "set", "permissionMode", "full-access"]);
    await expect(
      bed.run(["question", "answer", id, "yes", "--yes"]),
    ).resolves.toMatchObject({
      exit: 1,
      out: expect.stringContaining("changed since. Nothing was done."),
    });
    await expect(lastStatus()).resolves.toBe("held");
  });

  it("says the permission kept for the default agent, not the one of another", async () => {
    bed.app
      .get<symbol, FakeShellEnvironmentAdapter>(SHELL_ENVIRONMENT_PORT, {
        strict: false,
      })
      .runnables.add("/usr/bin/codex");
    await bed.run(["preference", "set", "permissionMode", "ask"]);
    await bed.run(["preference", "set", "defaultAgent", "codex"]);
    await bed.run([
      "preference",
      "set",
      "permissionMode",
      "full-access",
      "--agent",
      "codex",
    ]);
    await heldByScript();
    await approvalAsked();

    expect(bed.questions.open()[0]?.details).toContain(
      "Permission: full-access",
    );
  });

  it("says that the run it approves leaves the sandbox, and refuses the yes once that changed", async () => {
    await heldByScript();
    const { sessions } = bed.services;
    const rights = await sessions.rightsOf(SESSION);
    if (rights === null) {
      throw new Error("the session has no rights");
    }
    const read = vi
      .spyOn(sessions, "rightsOf")
      .mockResolvedValue({ ...rights, sandboxed: true });
    const id = await approvalAsked();
    expect(bed.questions.open()[0]?.details).toContain(
      "Runs outside the sandbox",
    );

    read.mockResolvedValue({ ...rights, sandboxed: false });
    await expect(
      bed.run(["question", "answer", id, "yes", "--yes"]),
    ).resolves.toMatchObject({
      exit: 1,
      out: expect.stringContaining("changed since. Nothing was done."),
    });
    await expect(lastStatus()).resolves.toBe("held");
  });

  it("prints the scripts of a held run before the user says yes", async () => {
    await heldByScript();
    const id = await approvalAsked();
    const read = await bed.run(["question", "answer", id, "yes"]);
    expect(read.exit).toBe(2);
    expect(read.err).toContain("echo changed");
    await expect(lastStatus()).resolves.toBe("held");
    await expect(
      bed.run(["question", "answer", id, "yes", "--yes"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(lastStatus()).resolves.not.toBe("held");
  });

  it("skips a held run, and says when none is held", async () => {
    await fetchEveryHour();
    await expect(
      bed.run(["automation", "skip", "Fetch"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining('No run of "Fetch" waits to start.'),
    });
    fakeFlowDiskOf(bed.app).putScripts(COMMAND_ROOT, {
      "scripts/fetch.sh": "#!/bin/sh\necho changed\n",
    });
    await bed.run(["automation", "run", "Fetch"]);

    await expect(
      bed.run(["automation", "skip", "Fetch"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["automation", "runs", "Fetch"]),
    ).resolves.toMatchObject({
      out: expect.stringContaining("skipped by you"),
    });
  });

  it("asks the person before an agent schedules what has more rights than it", async () => {
    await bed.run(["preference", "set", "permissionMode", "full-access"]);

    const ran = await bed.run(
      [
        "automation",
        "create",
        "Client report",
        "report",
        "0 8 * * *",
        "--input",
        `token=${SECRET}`,
        "--input",
        "client=acme",
      ],
      { actor: AGENT },
    );
    expect(ran.exit).toBe(3);
    const [question] = bed.questions.open();
    const details = question?.details.join("\n") ?? "";
    expect(details).toContain("Permission: full-access");
    expect(details).toContain("Input client: acme");
    expect(details).toContain("Input token: value not shown");
    expect(details).not.toContain(SECRET);
    await expect(bed.app.get(AutomationService).list(null)).resolves.toEqual(
      [],
    );
  });

  it("says the old and the new value of each input a change gives", async () => {
    await create("--input", `token=${SECRET}`);
    await bed.run(["preference", "set", "permissionMode", "full-access"]);
    const long = `${"a".repeat(200)}\nsecond line`;

    await bed.run(
      [
        "automation",
        "change",
        "Client report",
        "--input",
        `client=${long}`,
        "--input",
        "token=another-planted-secret",
      ],
      { actor: AGENT },
    );
    const details = bed.questions.open()[0]?.details.join("\n") ?? "";
    expect(details).toContain(
      `Input client: from acme to ${"a".repeat(200)}\n  second line`,
    );
    expect(details).toContain("Input token: value not shown");
    expect(details).not.toContain("planted");
  });

  it("says the inputs of a task a script starts from a flow", async () => {
    const { exit } = await bed.run(
      [
        "task",
        "new",
        "/report",
        "--input",
        "client=acme",
        "--input",
        `token=${SECRET}`,
      ],
      { actor: { kind: "step", taskId: TASK, runId: "r", seq: 2 } },
    );
    expect(exit).toBe(3);
    const details = bed.questions.open()[0]?.details.join("\n") ?? "";
    expect(details).toContain("Input client: acme");
    expect(details).toContain("Input token: value not shown");
    expect(details).not.toContain(SECRET);
  });

  it("says when a schedule runs, or what is wrong with it", async () => {
    const { out } = await bed.run(["automation", "preview", "0 8 * * *"]);
    expect(out.match(/ 08:00$/gmu)).toHaveLength(3);
    await expect(
      bed.run(["automation", "preview", "@daily"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("Write 5 fields"),
    });
  });

  it("lists the archived runs of one, by its name", async () => {
    await expect(bed.run(["automation", "archived"])).resolves.toMatchObject({
      exit: 0,
      out: "No run is archived.",
    });
    await create();
    await bed.run(["automation", "run", "Client report"]);
    const taskId = await vi.waitFor(async () => {
      const { out } = await bed.run([
        "automation",
        "runs",
        "Client report",
        "--json",
      ]);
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

    await expect(bed.run(["automation", "archived"])).resolves.toMatchObject({
      out: expect.stringMatching(/Client report +1 /u),
    });
    await expect(
      bed.run(["automation", "archived", "Client report"]),
    ).resolves.toMatchObject({
      out: expect.stringContaining(taskId.slice(-4)),
    });
    await expect(
      bed.run(["task", "show", taskId.slice(-4)]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /state +archived[^]*Automation: Client report/u,
      ),
    });
    await expect(bed.run(["task", "restore", taskId])).resolves.toMatchObject({
      exit: 0,
    });
  });
});
