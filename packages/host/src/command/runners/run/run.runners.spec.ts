import {
  type FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import { fakeSkillDiskOf } from "@repo/core/test-utils/skill-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000b001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000b001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-00000000b002";
const OTHER_SESSION = "0190a3c2-7b1e-7c00-9000-00000000b002";
const SHIP = "steps:\n  - skill: research\n  - skill: implement\n";
const CHECKED = "steps:\n  - run: ./scripts/check.sh\n  - skill: implement\n";
const CHECK = "#!/bin/sh\nexit 0\n";
const ASKED = [
  "version: 2",
  "steps:",
  "  - id: scope",
  "    ask: Which scope?",
  "    fields:",
  "      note: { type: text }",
  "    next:",
  "      go: implement",
  "      stop: end",
  "  - skill: implement",
  "    confirm: true",
  "",
].join("\n");
const DEEP = "steps:\n  - workflow: deep\n  - skill: implement\n";
const GREETS = [
  "version: 2",
  "inputs:",
  "  who: { type: text, required: true }",
  "steps:",
  "  - skill: implement",
  "",
].join("\n");
const REPORT = [
  "inputs:",
  "  client: { type: text, required: true }",
  "labels:",
  "  client: ${{ inputs.client }}",
  "  project: audit",
  "steps:",
  "  - skill: implement",
  "",
].join("\n");
const VAULT = [
  "version: 2",
  "inputs:",
  "  client: { type: text, required: true }",
  "  token: { type: text, required: true, secret: true }",
  "labels:",
  "  project: audit",
  "steps:",
  "  - skill: implement",
  "",
].join("\n");
const LAST_ASKS = [
  "version: 2",
  "steps:",
  "  - id: scope",
  "    ask: Ship it?",
  "    next: { yes: end, no: end }",
  "",
].join("\n");
const IN_PARTS = [
  "version: 2",
  "steps:",
  "  - id: try",
  "    run: ./scripts/check.sh",
  "    workspace: own",
  "    foreach: |",
  "      careful",
  "      terse",
  "  - choose: ${{ steps.try.outputs }}",
  "    ask: Which one?",
  "    merge: winner",
  "",
].join("\n");

describe("the commands of runs and steps", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "asked", text: ASKED },
      { name: "checked", text: CHECKED },
      { name: "deep", text: DEEP },
      { name: "last", text: LAST_ASKS },
      { name: "greets", text: GREETS },
      { name: "report", text: REPORT },
      { name: "vault", text: VAULT },
      { name: "parts", text: IN_PARTS },
    ]);
    fakeFlowDiskOf(bed.app).putScripts(COMMAND_ROOT, {
      "scripts/check.sh": CHECK,
      ".verdikt/flows/deep.js": 'export const meta = { name: "deep" };\n',
    });
    fakeSkillDiskOf(bed.app).put(`${COMMAND_ROOT}/.claude/skills`, [
      { folder: "research", text: "---\nname: research\n---\n" },
      { folder: "implement", text: "---\nname: implement\n---\n" },
    ]);
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("plays a flow with the agent named, and says the model it does not have", async () => {
    bed.app
      .get<symbol, FakeShellEnvironmentAdapter>(SHELL_ENVIRONMENT_PORT, {
        strict: false,
      })
      .runnables.add("/usr/bin/codex");
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "smart", text: `model: opus\n${SHIP}` },
    ]);
    const said = "This flow asks for opus, which Codex does not have.";

    const own = await bed.run(["task", "new", "/smart"]);
    expect(own).toMatchObject({ exit: 0 });
    expect(own.err).not.toContain(said);

    const other = await bed.run(["task", "new", "/smart", "--agent", "codex"]);
    expect(other).toMatchObject({ exit: 0 });
    expect(other.err).toContain(
      `${said} It runs with its default model instead.`,
    );
    const { out } = await bed.run(["session", "list", "--json"]);
    expect(out).toContain('"agent":"codex"');
  });

  async function start(prompt: string): Promise<void> {
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt });
  }

  it("plays a flow started in a task with the agent named", async () => {
    bed.app
      .get<symbol, FakeShellEnvironmentAdapter>(SHELL_ENVIRONMENT_PORT, {
        strict: false,
      })
      .runnables.add("/usr/bin/codex");
    await start("Fix the login");
    await expect(
      bed.run(["session", "new", "/ship", "--task", TASK, "--agent", "codex"]),
    ).resolves.toMatchObject({ exit: 0 });
    const { out } = await bed.run(["session", "list", "--json"]);
    expect(out).toContain('"agent":"codex"');
  });

  it("lists and shows a run, for a person in every task and for an agent in its own", async () => {
    await start("/ship the logout");

    await expect(bed.run(["run", "list"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("research (1/2)"),
    });
    const shown = await bed.run(["run", "show"], { actor: AGENT });
    expect(shown.out).toContain("ship");
    expect(shown.out).toMatch(
      /implement\s+skill\s+\/?implement\s+not reached/u,
    );
    const bySession = await bed.run(["run", "show", "--session", SESSION]);
    expect(bySession.out).toBe(shown.out);
  });

  it("pauses, resumes, stops and restarts, and says so when nothing could move", async () => {
    await start("/ship the logout");
    const as = ["--task", TASK];

    await expect(bed.run(["run", "pause", ...as])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Undo: verdikt run resume"),
    });
    const { out } = await bed.run(["run", "list", "--json"]);
    const runId = /"runId":\s*"([^"]+)"/u.exec(out)?.[1] ?? "";
    await expect(bed.run(["run", "show", runId])).resolves.toMatchObject({
      out: expect.stringContaining("paused"),
    });
    await expect(bed.run(["run", "resume", runId])).resolves.toMatchObject({
      exit: 0,
    });
    await expect(
      bed.run(["run", "restart", "research", ...as]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("The run could not restart:"),
    });
    await expect(
      bed.run(["step", "skip", "research", ...as]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["run", "restart", "nothing", ...as]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("research, implement"),
    });
    await expect(bed.run(["run", "stop", ...as])).resolves.toMatchObject({
      exit: 0,
    });
    await expect(
      bed.run(["run", "restart", "research", "--args", "the button", ...as]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Restarted from "research"\.\nThe code is on \S+\. What the run did before is kept: verdikt run code --task \w+$/u,
      ),
    });
  });

  it("names the step to look at when an output cannot be refreshed", async () => {
    await start("/ship the logout");
    await expect(
      bed.run(["step", "refresh", "research", "pr", "--task", TASK]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringMatching(
        /cannot be refreshed\.\nTry: verdikt step show research --run \w{4}/u,
      ),
    });
  });

  it("plays a run again, says first what it would keep, and gives the id of the new one", async () => {
    await start("/ship the logout");
    await bed.run(["run", "stop", "--task", TASK]);

    await expect(
      bed.run(["run", "again", "--task", TASK, "--dry-run"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(/research\s+play\s+it had not finished/u),
    });
    const again = await bed.run(["run", "again", "--task", TASK]);
    expect(again).toMatchObject({
      exit: 0,
      out: expect.stringMatching(/Undo: verdikt run stop \w{4}$/u),
    });
    const id = /run stop (\w{4})$/u.exec(again.out)?.[1] ?? "";
    await expect(bed.run(["run", "show", id])).resolves.toMatchObject({
      out: expect.stringContaining("running"),
    });
  });

  it("plays a run again with the client its task has now, and says so", async () => {
    await start("/report acme");
    await bed.run(["run", "stop", "--task", TASK]);
    await bed.run(["label", "set", "client=nova", "--task", TASK]);
    const said = "client is nova, the value of the task, instead of acme.";

    await expect(
      bed.run(["run", "again", "--task", TASK, "--dry-run"]),
    ).resolves.toMatchObject({ exit: 0, out: expect.stringContaining(said) });
    await expect(
      bed.run(["run", "again", "--task", TASK]),
    ).resolves.toMatchObject({ exit: 0, out: expect.stringContaining(said) });
  });

  it("gives the line that starts a new task when the flow always sets another label", async () => {
    await start("/report acme");
    await bed.run(["run", "stop", "--task", TASK]);
    await bed.run(["label", "set", "project=mine", "--task", TASK]);

    await expect(
      bed.run(["run", "again", "--task", TASK]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringMatching(
        /this task has project=mine[\s\S]*Try: verdikt task new \/report --input client=acme --repo \S+ --agent claude$/u,
      ),
    });
  });

  it("plays again a flow that did not change once its client did", async () => {
    await start("/report acme");
    await bed.run(["run", "stop", "--task", TASK]);
    const again = ["run", "again", "--task", TASK, "--modified", "--dry-run"];
    await expect(bed.run(again)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("The flow has not changed since this run."),
    });

    await bed.run(["label", "set", "client=nova", "--task", TASK]);

    await expect(bed.run(again)).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /implement\s+play\s+one of its inputs changed/u,
      ),
    });
  });

  it("names the secret inputs of the run in the line that starts a new task", async () => {
    const inputs = ["--input", "client=acme", "--input", "token=s3cret"];
    await bed.run(["task", "new", "/vault", ...inputs]);
    const { out } = await bed.run(["run", "list", "--json"]);
    const taskId = /"taskId":\s*"([^"]+)"/u.exec(out)?.[1] ?? "";
    await bed.run(["run", "stop", "--task", taskId]);
    await bed.run(["label", "set", "project=mine", "--task", taskId]);

    const refused = await bed.run(["run", "again", "--task", taskId]);

    expect(refused.err).toMatch(
      /Try: verdikt task new \/vault --input client=acme --input token=<value> --repo \S+ --agent claude$/u,
    );
    expect(refused.err).not.toContain("s3cret");
  });

  it("answers what a step asks and approves the next one, asking the person first when an agent does it", async () => {
    await start("/asked the logout");
    await bed.createTask({
      id: OTHER_TASK,
      sessionId: OTHER_SESSION,
      prompt: "Look after the run",
    });
    const as = ["--task", TASK];

    await expect(
      bed.run(["step", "show", "scope", ...as]),
    ).resolves.toMatchObject({
      out: expect.stringContaining("Which scope?"),
    });
    await expect(
      bed.run(["step", "answer", "scope", "maybe", ...as]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("go, stop"),
    });
    await expect(
      bed.run(["step", "answer", "scope", "go", "--field", "x=1", ...as]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("It has: note"),
    });
    await expect(
      bed.run(["step", "approve", "scope", ...as]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["step", "answer", "scope", "go", "--field", "note=all", ...as]),
    ).resolves.toMatchObject({ exit: 0, out: 'Answered "scope".' });
    await expect(
      bed.run(["step", "approve", "implement", "--task", TASK], {
        actor: {
          kind: "session",
          taskId: OTHER_TASK,
          sessionId: OTHER_SESSION,
        },
      }),
    ).resolves.toMatchObject({
      exit: 3,
      err: expect.stringContaining("has not answered yet"),
    });
    await expect(
      bed.run(["step", "approve", "implement", ...as]),
    ).resolves.toMatchObject({ exit: 0, out: 'Approved "implement".' });
  });

  it("shows no answer for a question the run was stopped on", async () => {
    await start("/last");
    await bed.run(["run", "stop", "--task", TASK]);
    const { out } = await bed.run(["run", "show", "--task", TASK, "--json"]);
    const { steps }: { steps: { stepRuns: unknown[] }[] } = JSON.parse(out);
    expect(steps[0]?.stepRuns[0]).toMatchObject({
      status: "canceled",
      answer: null,
    });
  });

  it("says who answered a question, and what", async () => {
    await start("/last");
    await bed.run(["step", "answer", "scope", "no", "--task", TASK]);
    const { out } = await bed.run(["step", "show", "scope", "--task", TASK]);
    expect(out).toMatch(/answer +no/u);
    expect(out).toMatch(/answered by +you, at /u);
  });

  it("points to what an open run waits for, instead of playing it again", async () => {
    await start("/last");
    await expect(
      bed.run(["run", "again", "--task", TASK]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("verdikt step answer scope"),
    });
  });

  it("says that the run of an archived task comes back with it", async () => {
    await start("/last");
    const { out } = await bed.run(["run", "list", "--json"]);
    const runId = /"runId":\s*"([^"]+)"/u.exec(out)?.[1] ?? "";
    await bed.run(["task", "archive", TASK]);
    await expect(bed.run(["run", "show", runId])).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(`verdikt task restore ${TASK.slice(-4)}`),
    });
  });

  it("shows what the script of a step wrote, once and until its end", async () => {
    await start("/ship the logout");
    await expect(
      bed.run(["step", "logs", "research", "--task", TASK]),
    ).resolves.toMatchObject({ exit: 0, out: "This step ran no script yet." });
    await expect(
      bed.run(["run", "logs", "--task", TASK]),
    ).resolves.toMatchObject({ out: "This run played no script." });
    await expect(
      bed.run(["step", "phases", "research", "--task", TASK]),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("goes on to the next step, once, and refuses when the run waits for nothing", async () => {
    await start("/ship the logout");
    const next = await bed.run(["run", "next", "--session", SESSION]);
    expect(next).toMatchObject({ exit: 0 });
    await vi.waitFor(async () => {
      const { out } = await bed.run(["run", "list"]);
      expect(out).toContain("implement (2/2)");
    });
    await expect(
      bed.run(["run", "next", "--session", SESSION]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("could not start"),
    });
  });

  it("goes on after a step that plays a workflow", async () => {
    await bed.run(["flow", "trust", "deep"]);
    await start("/deep");
    await expect(
      bed.run(["run", "next", "--session", SESSION]),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("says what the last step of a run waits for, and waits no longer than that", async () => {
    await start("/last");
    await expect(
      bed.run(["run", "show", "--task", TASK]),
    ).resolves.toMatchObject({
      out: expect.stringMatching(
        /"scope" asks: Ship it\? One of: yes, no\.\nNext: verdikt step answer scope <answer> --run \w{4}/u,
      ),
    });
    await expect(
      bed.run(["task", "new", "/last", "--wait"]),
    ).resolves.toMatchObject({
      exit: 3,
      out: expect.stringContaining("Ship it?"),
    });
  });

  it("waits for a run whose worktree is still being made", async () => {
    const { git } = bed.fakes;
    const add = git.addWorktree.bind(git);
    const made = Promise.withResolvers<null>();
    vi.spyOn(git, "addWorktree").mockImplementation(async (input) => {
      await made.promise;
      return add(input);
    });
    await bed.run(["flow", "trust", "parts"]);
    const waiting = bed.run(["task", "new", "/parts", "--wait"]);
    await vi.waitFor(async () => {
      const { out } = await bed.run(["run", "list"]);
      expect(out).toContain("parts");
    });
    const [, id = ""] =
      /^(\w{4})\s+parts/mu.exec((await bed.run(["run", "list"])).out) ?? [];
    await expect(bed.run(["run", "show", id])).resolves.toMatchObject({
      exit: 5,
      err: expect.stringContaining("has not begun"),
    });
    made.resolve(null);
    await expect(waiting).resolves.toMatchObject({
      out: expect.stringContaining('at "try'),
    });
  });

  it("stops waiting for a run whose worktree could not be made", async () => {
    vi.spyOn(bed.fakes.git, "addWorktree").mockResolvedValue("unknown");
    await bed.run(["flow", "trust", "parts"]);
    await expect(
      bed.run(["task", "new", "/parts", "--wait"]),
    ).resolves.toMatchObject({
      exit: 1,
      out: expect.stringContaining("verdikt task retry-worktree"),
    });
  });

  it("says with which inputs a run started, in the line that starts it and in the run", async () => {
    const started = await bed.run([
      "task",
      "new",
      "/greets",
      "--input",
      "who=Zoe",
    ]);
    expect(started.out).toMatch(
      / in platform with who=Zoe\. Wait for it: verdikt run show \w{4} --wait\./u,
    );
    const id = /run show (\w{4})/u.exec(started.out)?.[1] ?? "";
    await expect(bed.run(["run", "show", id])).resolves.toMatchObject({
      out: expect.stringMatching(/^inputs\s+who=Zoe$/mu),
    });
    const { out } = await bed.run(["run", "show", id, "--json"]);
    expect(JSON.parse(out)).toMatchObject({
      inputs: [{ name: "who", value: "Zoe" }],
    });
  });

  it.each(["/greets --input who=Zoe", "/greets --who Zoe"])(
    "refuses inputs left inside the quotes: %s",
    async (prompt) => {
      await expect(bed.run(["task", "new", prompt])).resolves.toMatchObject({
        exit: 2,
        err: expect.stringContaining(
          "verdikt task new /greets --input who=Zoe",
        ),
      });
      await expect(bed.run(["task", "list"])).resolves.toMatchObject({
        out: "No task yet.",
      });
    },
  );

  it("names the nearest flow when it knows none of that name, inputs or not", async () => {
    await expect(
      bed.run(["task", "new", "/greet", "--input", "who=Zoe"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: 'No flow is named "greet" in platform. Did you mean "greets"?\nTry: verdikt flow list',
    });
  });

  it.each([
    ["a skill", "/ship the logout"],
    ["a question", "/last"],
  ])("gives the run of a flow that starts with %s", async (_, prompt) => {
    const { out } = await bed.run(["task", "new", prompt, "--json"]);
    const { runId } = JSON.parse(out);
    expect(runId).toEqual(expect.any(String));
    await start("Look after it");
    const other = await bed.run([
      "session",
      "new",
      prompt,
      "--task",
      TASK,
      "--json",
    ]);
    expect(JSON.parse(other.out)).toMatchObject({ runId: expect.any(String) });
  });

  it("refuses before any question what cannot be: a step gone past, an output nobody waits for, a run that plays", async () => {
    await start("/ship the logout");
    await expect(
      bed.run(["run", "restart", "research", "--task", TASK]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringMatching(
        /its step "research" still plays\.[^\n]+\nTry: verdikt run stop \w{4}$/u,
      ),
    });
    await expect(
      bed.run(["step", "enter", "research", "url", "x"], { actor: AGENT }),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining('"research" waits for no output.'),
    });
    await bed.run(["run", "next", "--session", SESSION]);
    await expect(
      bed.run(["step", "rerun", "research"], { actor: AGENT }),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringMatching(
        /the run went on to "implement"\.[^\n]+\nTry: verdikt run restart research --run \w{4}$/u,
      ),
    });
    expect(bed.questions.open()).toEqual([]);
    const passed = await bed.run(["step", "show", "research", "--task", TASK]);
    expect(passed.out).not.toContain("Next:");
  });

  it("says why nothing moved: the run is over, or what it waits for", async () => {
    await start("/last");
    const as = ["--task", TASK];
    const { out } = await bed.run(["run", "list", "--json"]);
    const runId = /"runId":\s*"([^"]+)"/u.exec(out)?.[1] ?? "";
    await expect(bed.run(["run", "resume", runId])).resolves.toMatchObject({
      exit: 1,
      err: expect.stringMatching(
        /could not be resumed\. "scope" asks: Ship it\? One of: yes, no\.\nTry: verdikt step answer scope <answer> --run \w{4}$/u,
      ),
    });
    await bed.run(["step", "answer", "scope", "yes", ...as]);
    await expect(bed.run(["run", "stop", runId])).resolves.toMatchObject({
      exit: 1,
      err: expect.stringMatching(
        /could not be stopped\. This run is already over \(success\)\.\nTry: verdikt run show \w{4}$/u,
      ),
    });
  });

  it("names a round of a step, and says how many there were", async () => {
    await start("/ship the logout");
    const as = ["--task", TASK];
    await expect(
      bed.run(["step", "show", "research", "--round", "1", ...as]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["step", "show", "research", "--round", "2", ...as]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining('"research" played 1 round, and no round 2'),
    });
    await expect(
      bed.run(["step", "logs", "research", "--round", "0", ...as]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("uses the words of the list for the state of a run", async () => {
    await start("/last");
    await expect(bed.run(["run", "list"])).resolves.toMatchObject({
      out: expect.stringContaining("needs you"),
    });
    await expect(
      bed.run(["run", "show", "--task", TASK]),
    ).resolves.toMatchObject({
      out: expect.stringMatching(/^state\s+needs you$/mu),
    });
    const { out } = await bed.run(["task", "new", "/last", "--wait"]);
    expect(out).toContain('needs you, at "scope"');
  });

  it("lets an agent name the run of another task", async () => {
    await start("/ship the logout");
    const { out } = await bed.run(["run", "list", "--json"]);
    const runId = /"runId":\s*"([^"]+)"/u.exec(out)?.[1] ?? "";
    await bed.createTask({
      id: OTHER_TASK,
      sessionId: OTHER_SESSION,
      prompt: "Look after the run",
    });
    await expect(
      bed.run(["run", "pause", runId.slice(-4)], {
        actor: {
          kind: "session",
          taskId: OTHER_TASK,
          sessionId: OTHER_SESSION,
        },
      }),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining('Paused "ship"'),
    });
  });

  it("tells the person everything an agent typed, not only the step", async () => {
    await start("/ship the logout");
    const asked = await bed.run(["run", "leave-out", "research", "screen"], {
      actor: AGENT,
    });
    expect(asked.exit).toBe(3);
    const id = /question show (\w{4})/u.exec(asked.err)?.[1] ?? "";
    await expect(bed.run(["question", "show", id])).resolves.toMatchObject({
      out: expect.stringContaining("lane: screen"),
    });
  });
});
