import { fakeScriptsOf } from "@repo/core/test-utils/script-testing";
import type { Actor } from "@repo/host/command/actor";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { CoreAnswers } from "@repo/host/test/core-answers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000d001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000d001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };
const WORKTREE = "/fake/home/Verdikt/worktrees/platform/fix-the-login";
const STARTED_HERE = 5000;

describe("the commands of the scripts of a task", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    fakeScriptsOf(bed.app).scripts.write(
      `${WORKTREE}/.verdikt/launch.sh`,
      "#!/bin/sh\necho ready\n",
    );
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await vi.waitFor(async () => {
      const { out } = await bed.run(["script", "show", "launch", ...as]);
      if (!out.includes("waiting")) {
        throw new Error("the script does not wait to be trusted yet");
      }
    });
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  const as = ["--task", TASK];

  function pidOf(): number {
    const { rows } = fakeScriptsOf(bed.app).processes;
    return rows.find(({ pid }) => pid >= STARTED_HERE)?.pid ?? 0;
  }

  it("shows what waits, trusts it, prints its log to the end and stops trusting the repo", async () => {
    await expect(
      bed.run(["script", "run", "launch", ...as]),
    ).resolves.toMatchObject({
      exit: 3,
      out: expect.stringContaining("verdikt script trust launch --task d001"),
    });
    await expect(
      bed.run(["script", "stop", "launch", ...as]),
    ).resolves.toMatchObject({ exit: 1 });

    const trusted = await bed.run(["script", "trust", "launch", ...as]);
    expect(trusted).toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Trusted "launch"[^\n]*every script of "platform": verdikt script revoke platform$/u,
      ),
      err: expect.stringContaining("echo ready"),
    });
    await expect(bed.run(["script", "list"])).resolves.toMatchObject({
      out: expect.stringContaining("Fix the login"),
    });

    const { processes } = fakeScriptsOf(bed.app);
    const pid = pidOf();
    processes.write(pid, { stream: "out", text: "ready\n" });
    const watched = bed.run(["script", "logs", "launch", "--watch", ...as]);
    processes.exit(pid, { code: 0, signal: null, error: null });
    await expect(watched).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("Ended: passed, exit 0."),
    });
    await expect(
      bed.run(["script", "logs", "launch", ...as]),
    ).resolves.toMatchObject({ out: "ready\nEnded: passed, exit 0." });
    await expect(bed.run(["script", "trusted"])).resolves.toMatchObject({
      out: expect.stringContaining(".verdikt/launch.sh"),
    });
    await expect(
      bed.run(["script", "revoke", "platform"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(bed.run(["script", "trusted"])).resolves.toMatchObject({
      out: expect.stringContaining(
        "the scripts, the tools and the MCP servers of no repo",
      ),
    });
  });

  it("lists the flow scripts and the MCP servers it trusts, and forgets the personal ones", async () => {
    const repos = {
      repos: [
        {
          repoId: "0190a3c2-7b1e-7c00-8000-00000000d0d0",
          name: "platform",
          scripts: [],
          flowScripts: ["scripts/check.sh"],
          flows: [],
          tools: ["videos/search"],
          mcpServers: ["linear"],
        },
      ],
      personalFlows: [],
      personalTools: ["resize"],
      personalMcpServers: ["notes"],
      portRangeSize: 10,
    };
    const answers = new CoreAnswers(bed.services, {
      listTrustedRepos: repos,
      revokeTrust: undefined,
    });
    const { out } = await bed.run(["script", "trusted"]);
    expect(out).toMatch(
      /platform +- +scripts\/check\.sh +- +videos\/search +linear/u,
    );
    expect(out).toContain(
      "Personal tools: resize.\nPersonal MCP servers: notes.\nTo stop trusting them: verdikt script revoke --personal",
    );
    await expect(
      bed.run(["script", "revoke", "--personal"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: "Revoked the trust of your personal flows, tools and MCP servers.",
    });
    expect(answers.askedOf("revokeTrust")).toEqual([{ repoId: null }]);
    await expect(bed.run(["script", "revoke"])).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("Say which repo, or --personal"),
    });
    await expect(
      bed.run(["script", "revoke", "platform", "--personal"]),
    ).resolves.toMatchObject({ exit: 2 });
    expect(answers.askedOf("revokeTrust")).toHaveLength(1);
  });

  it("prints the script a question asks to trust, or says it changed since", async () => {
    await bed.run(["script", "trust", "launch"], { actor: AGENT });
    const id = bed.questions.open()[0]?.id ?? "";
    await expect(bed.run(["question", "show", id])).resolves.toMatchObject({
      out: expect.stringContaining(
        ".verdikt/launch.sh:\n#!/bin/sh\necho ready",
      ),
    });
    fakeScriptsOf(bed.app).scripts.write(
      `${WORKTREE}/.verdikt/launch.sh`,
      "#!/bin/sh\necho other\n",
    );
    await bed.run(["script", "run", "launch", ...as]);
    await expect(bed.run(["question", "show", id])).resolves.toMatchObject({
      out: expect.stringContaining("The script changed since the question."),
    });
  });

  it("lets a person decline, and has an agent ask for both", async () => {
    await expect(
      bed.run(["script", "trust", "launch"], { actor: AGENT }),
    ).resolves.toMatchObject({ exit: 3 });
    await expect(
      bed.run(["script", "decline", "launch", ...as]),
    ).resolves.toMatchObject({ exit: 0, out: 'Declined "launch".' });
    await expect(
      bed.run(["script", "trust", "launch", ...as]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringMatching(
        /it is declined\.\nTry: verdikt script run launch --task \w+$/u,
      ),
    });
    await expect(
      bed.run(["script", "show", "build", ...as]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  async function agentAsks(): Promise<string> {
    const { err } = await bed.run(["script", "trust", "launch"], {
      actor: AGENT,
    });
    expect(bed.questions.open()).toHaveLength(1);
    return /question show (\w+)/u.exec(err)?.[1] ?? "";
  }

  it("settles the question of the agent when the person answers the same script elsewhere", async () => {
    const id = await agentAsks();
    await bed.run(["script", "trust", "launch", ...as]);
    expect(bed.questions.open()).toEqual([]);
    await expect(bed.run(["question", "show", id])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("The user said yes"),
    });
  });

  it("settles it with a no when the person declines that script", async () => {
    const id = await agentAsks();
    await bed.run(["script", "decline", "launch", ...as]);
    expect(bed.questions.open()).toEqual([]);
    await expect(bed.run(["question", "show", id])).resolves.toMatchObject({
      exit: 1,
      out: expect.stringContaining("The user said no"),
    });
  });

  it("names the command that reads the script again when there was none", async () => {
    const { scripts } = fakeScriptsOf(bed.app);
    scripts.remove(`${WORKTREE}/.verdikt/launch.sh`);
    await bed.run(["script", "run", "launch", ...as]);
    const again = "verdikt script run launch --task d001";
    await expect(
      bed.run(["script", "show", "launch", ...as]),
    ).resolves.toMatchObject({ out: expect.stringContaining(again) });
    await expect(
      bed.run(["script", "trust", "launch", ...as]),
    ).resolves.toMatchObject({ exit: 1, err: expect.stringContaining(again) });
  });
});
