import {
  type FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000aa01";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000aa01";

describe("the commands that name an agent", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  async function printed(...argv: string[]): Promise<unknown> {
    const { out } = await bed.run([...argv, "--json"]);
    return JSON.parse(out);
  }

  it("lists the agents found on this device, and leaves out the others", async () => {
    await expect(printed("agent", "list")).resolves.toEqual({
      agents: [
        {
          id: "claude",
          agent: "Claude",
          path: "/usr/bin/claude",
          version: "2.4.1",
          isDefault: true,
        },
      ],
    });
  });

  it("lists the models of the agent named, and of the default agent without a name", async () => {
    const byDefault = await printed("agent", "models");
    const ofCodex = await printed("agent", "models", "--agent", "Codex");
    expect(ofCodex).not.toEqual(byDefault);
    await expect(
      printed("agent", "models", "--agent", "claude"),
    ).resolves.toEqual(byDefault);
  });

  it("refuses an agent nobody knows, with those there are", async () => {
    await expect(
      bed.run(["agent", "models", "--agent", "mauve"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining(
        'There is no agent "mauve". There are: claude, codex, grok.',
      ),
    });
  });

  it("keeps a choice of one agent apart from the others", async () => {
    const before = await printed("preference", "list");
    await expect(
      bed.run(["preference", "set", "effort", "low", "--agent", "codex"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringMatching(
        /^Set "effort" to "low"\. Undo: verdikt preference set effort \w+ --agent codex$/u,
      ),
    });
    const after = await printed("preference", "list");
    expect(after).toMatchObject({ agentChoices: { codex: { effort: "low" } } });
    expect(after).toEqual({
      ...Object(before),
      agentChoices: expect.anything(),
    });
  });

  it("chooses the default agent, plays with it what names none, and undoes it", async () => {
    bed.app
      .get<symbol, FakeShellEnvironmentAdapter>(SHELL_ENVIRONMENT_PORT, {
        strict: false,
      })
      .runnables.add("/usr/bin/codex");

    await expect(
      bed.run(["preference", "set", "default-agent", "codex"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Set "defaultAgent" to "codex". Undo: verdikt preference set defaultAgent none',
    });
    await expect(printed("agent", "list")).resolves.toMatchObject({
      agents: [
        { id: "claude", isDefault: false },
        { id: "codex", isDefault: true },
      ],
    });
    await expect(printed("agent", "models")).resolves.toEqual(
      await printed("agent", "models", "--agent", "codex"),
    );
    await expect(
      bed.run(["preference", "set", "effort", "low"]),
    ).resolves.toMatchObject({
      out: expect.stringContaining("--agent codex"),
    });

    await bed.run(["preference", "set", "defaultAgent", "none"]);

    await expect(printed("preference", "list")).resolves.toMatchObject({
      defaultAgent: null,
    });
    await expect(
      bed.run(["preference", "set", "defaultAgent", "mauve"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it.each([
    ["notificationSound", "off"],
    ["agentChoices", "{}"],
  ])("refuses to set %s for one agent", async (name, value) => {
    await expect(
      bed.run(["preference", "set", name, value, "--agent", "codex"]),
    ).resolves.toMatchObject({ exit: 2 });
  });

  it("starts a session with the agent named", async () => {
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await expect(
      bed.run([
        "session",
        "new",
        "Review it",
        "--task",
        TASK,
        "--agent",
        "codex",
      ]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      printed("session", "list", "--task", TASK),
    ).resolves.toMatchObject({
      sessions: expect.arrayContaining([
        expect.objectContaining({ id: SESSION, agent: "claude" }),
        expect.objectContaining({ agent: "codex" }),
      ]),
    });
  });
});
