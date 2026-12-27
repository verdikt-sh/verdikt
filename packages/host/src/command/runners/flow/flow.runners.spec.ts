import { fakeFlowDiskOf, FAKE_HOME } from "@repo/core/test-utils/flow-testing";
import { fakeOpenInOf } from "@repo/core/test-utils/open-in-testing";
import { fakeSkillDiskOf } from "@repo/core/test-utils/skill-testing";
import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000c001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const SHIP =
  "description: Research then implement\nsteps:\n  - skill: research\n  - skill: implement\n";
const CHECKED = "steps:\n  - run: ./scripts/check.sh\n  - skill: implement\n";
const CHECK = "#!/bin/sh\nexit 0\n";

describe("the commands of flows", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    const disk = fakeFlowDiskOf(bed.app);
    disk.put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "checked", text: CHECKED },
    ]);
    disk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "ship", text: "steps:\n  - skill: research\n" },
    ]);
    disk.putScripts(COMMAND_ROOT, { "scripts/check.sh": CHECK });
    fakeSkillDiskOf(bed.app).put(`${COMMAND_ROOT}/.claude/skills`, [
      { folder: "research", text: "---\nname: research\n---\n" },
      { folder: "implement", text: "---\nname: implement\n---\n" },
    ]);
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("lists every flow, and takes the one of the repo it runs in when two have a name", async () => {
    const listed = await bed.run(["flow", "list"]);
    expect(listed.out).toMatch(/ship\s+platform\s+2/u);
    expect(listed.out).toMatch(/ship\s+Personal\s+1/u);

    const shown = await bed.run(["flow", "show", "ship"]);
    expect(shown).toMatchObject({ exit: 0 });
    expect(shown.out).toContain("Research then implement");
    expect(shown.out).toMatch(
      /\nNext: verdikt task new \/ship --repo platform$/u,
    );
    expect(shown.out).toMatch(/research\s+skill\s+research\s+implement/u);
    await expect(
      bed.run(["flow", "show", "personal::ship"]),
    ).resolves.toMatchObject({ out: expect.stringContaining("Personal") });
    await expect(bed.run(["flow", "show", "shop"])).resolves.toMatchObject({
      exit: 1,
    });
  });

  it("says what a flow waits for, trusts its scripts, then says it can start", async () => {
    await expect(bed.run(["flow", "ready", "checked"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(
        "verdikt flow trust checked --repo platform",
      ),
    });
    const trusted = await bed.run(["flow", "trust", "checked"]);
    expect(trusted).toMatchObject({
      exit: 0,
      out: 'Trusted the scripts of "checked". To stop trusting every script of "platform": verdikt script revoke platform',
    });
    expect(trusted.err).toContain("exit 0");
    await expect(bed.run(["flow", "ready", "checked"])).resolves.toMatchObject({
      out: `"checked" can start in "platform".\nNext: verdikt task new /checked --repo platform`,
    });
    await expect(bed.run(["flow", "trust", "checked"])).resolves.toMatchObject({
      exit: 0,
      out: 'No script or tool of "checked" waits to be trusted.',
    });
    await bed.run(["script", "revoke", "platform"]);
    await expect(
      bed.run(["flow", "trust", "checked", "--dry-run"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Nothing was done."),
      err: expect.stringContaining("exit 0"),
    });
    await expect(bed.run(["flow", "ready", "checked"])).resolves.toMatchObject({
      out: expect.stringContaining("verdikt flow trust checked"),
    });
  });

  it("finds a flow that only a branch has, and gives commands that work", async () => {
    const branch = "agent/x";
    bed.fakes.git.addRepository({
      root: COMMAND_ROOT,
      userName: "Ada",
      branches: ["main", branch],
    });
    bed.fakes.git.commitBranch({
      root: COMMAND_ROOT,
      ref: `refs/heads/${branch}`,
      commit: "c9",
      tree: {
        ".verdikt/flows/shift.yaml": `version: 2\n${CHECKED}`,
        ".claude/skills/implement/SKILL.md": "---\nname: implement\n---\n",
        "scripts/check.sh": CHECK,
      },
    });
    const refused = await bed.run([
      "task",
      "new",
      "/shift",
      "--branch",
      branch,
    ]);
    const hint = /Try: verdikt (flow trust .+)$/u.exec(refused.err)?.[1] ?? "";
    expect(hint).toContain(`--branch refs/heads/${branch}`);
    for (const verb of ["show", "ready"]) {
      await expect(
        bed.run(["flow", verb, "shift", "--branch", branch]),
      ).resolves.toMatchObject({
        exit: 0,
        out: expect.stringContaining("shift"),
      });
    }
    await expect(bed.run(hint.split(" "))).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining('Trusted the scripts of "shift"'),
    });
    await expect(bed.run(["flow", "show", "shift"])).resolves.toMatchObject({
      exit: 1,
    });
  });

  it("asks the person before an agent trusts a script", async () => {
    await expect(
      bed.run(["flow", "trust", "checked"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    await expect(
      bed.run(["flow", "test", "checked", "check"], { actor: AGENT }),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("--trust"),
    });
  });

  it("creates the file of a flow, and gives the command that deletes it", async () => {
    const created = await bed.run(["flow", "create", "release"]);
    expect(created).toMatchObject({
      exit: 0,
      out: expect.stringContaining("Undo: verdikt flow delete release\n"),
    });
    await expect(
      bed.run(["flow", "delete", "release", "--yes"]),
    ).resolves.toMatchObject({ exit: 0, out: 'Deleted "release".' });
    await expect(
      bed.run(["flow", "create", "x", "--personal", "--repo", "platform"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("says what a flow name may hold", async () => {
    await expect(
      bed.run(["flow", "create", "bad name!"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(
        "A flow name holds letters, digits, dots, dashes and underscores",
      ),
    });
  });

  it("says the flow is created when only its editor did not open", async () => {
    const { launcher } = fakeOpenInOf(bed.app);
    await bed.run(["flow", "create", "first"]);
    const [plan] = launcher.plans.slice(-1);
    launcher.answer(
      {
        program: plan?.program ?? "open",
        args: (plan?.args ?? []).map((arg) => arg.replace("first", "second")),
      },
      { state: "missing" },
    );
    const created = await bed.run(["flow", "create", "second"]);
    expect(created).toMatchObject({
      exit: 1,
      out: "",
      err: expect.stringMatching(
        /^Created "second"\. Undo: verdikt flow delete second\nIts file: \S+\/second\.yaml\nIts editor did not open: /u,
      ),
    });
    await expect(bed.run(["flow", "list"])).resolves.toMatchObject({
      out: expect.stringContaining("second"),
    });
  });

  it("starts an agent that writes or changes a flow, never with more rights than its own", async () => {
    const written = await bed.run([
      "flow",
      "write",
      "release",
      "Build then publish",
    ]);
    expect(written).toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Started a conversation about "release"\. Follow it: verdikt task show \w{4}/u,
      ),
    });
    await expect(
      bed.run(
        ["flow", "change", "ship", "Add a step", "--permission", "full-access"],
        { actor: AGENT },
      ),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("never has more rights than yours"),
    });
    await expect(
      bed.run(["flow", "change", "ship", "Add a step", "--effort", "huge"]),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(
      bed.run(["flow", "change", "ship", "Add a step"]),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("refuses to throw away what a flow did not change, and to suggest what it does not", async () => {
    await expect(
      bed.run(["flow", "discard", "ship", "--yes"]),
    ).resolves.toMatchObject({ exit: 1 });
    await expect(
      bed.run(["flow", "suggest", "ship", "client"]),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(bed.run(["flow", "diff", "ship"])).resolves.toMatchObject({
      exit: 0,
    });
    await expect(
      bed.run(["flow", "test", "ship", "research"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("not a script step"),
    });
  });

  it("names the inputs a flow still needs the way a command gives them", async () => {
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      {
        name: "asking",
        text: "version: 2\ninputs:\n  issue: { type: text, required: true }\nsteps:\n  - skill: implement\n",
      },
    ]);
    const wanted = expect.stringContaining(
      "It needs --input issue=<value>.",
    ) as unknown;
    await expect(bed.run(["flow", "ready", "asking"])).resolves.toMatchObject({
      exit: 0,
      out: wanted,
    });
    await expect(bed.run(["task", "new", "/asking"])).resolves.toMatchObject({
      exit: 1,
      err: wanted,
    });
    await expect(bed.run(["flow", "trust", "asking"])).resolves.toMatchObject({
      exit: 0,
      out: 'No script or tool of "asking" waits to be trusted.',
    });
  });

  it("shows the lines around a mistake as they are written", async () => {
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "torn", text: "version: 2\nsteps:\n  - run: nowhere\n" },
    ]);
    const { out } = await bed.run(["flow", "show", "torn"]);
    expect(out).toMatch(/^ {2}2 {2}steps:$/mu);
    expect(out).toMatch(/^ {2}3 {4}- run: nowhere$/mu);
  });

  it("starts no plain session when the flow it names is broken", async () => {
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "torn", text: "version: 2\nsteps:\n  - run: nowhere\n" },
    ]);
    const refused = {
      exit: 1,
      err: expect.stringMatching(
        /The flow "torn" cannot start[^]*Try: verdikt flow show torn$/u,
      ) as unknown,
    };
    await expect(bed.run(["task", "new", "/torn now"])).resolves.toMatchObject(
      refused,
    );
    await expect(bed.run(["flow", "trust", "torn"])).resolves.toMatchObject(
      refused,
    );
    await expect(bed.run(["flow", "ready", "torn"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("verdikt flow show torn"),
    });
  });
});
