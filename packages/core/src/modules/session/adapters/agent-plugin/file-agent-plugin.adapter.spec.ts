import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  AGENT_COMMAND_HELP,
  AGENT_COMMAND_USAGE,
  ANSWERED_MESSAGE,
  ENDED_SESSION_MESSAGE,
  OUTSIDE_SESSION_MESSAGE,
  REPORTED_MESSAGE,
  SANDBOXED_MESSAGE,
  UNREACHABLE_MESSAGE,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-command-script.template";
import {
  AGENT_COMMAND_PATH,
  AGENT_COMMAND_SCRIPT_PATH,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import { FileAgentPluginAdapter } from "@repo/core/modules/session/adapters/agent-plugin/file-agent-plugin.adapter";
import type {
  FrictionArrival,
  HookReport,
  OnAnswerArrival,
  ToolReply,
} from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { NodeHttpHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/node-http-hook-receiver.adapter";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

const TOKEN = "f1e2d3c4-b5a6-4789-9abc-def012345678";

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

function run(
  command: string,
  { args, env }: { args: string[]; env: Record<string, string> },
): Promise<Run> {
  return promisify(execFile)(command, args, {
    env: { PATH: process.env.PATH ?? "", ...env },
  }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error: unknown) => {
      const code: unknown = Reflect.get(Object(error), "code");
      return {
        code: typeof code === "number" ? code : -1,
        stdout: String(Reflect.get(Object(error), "stdout")),
        stderr: String(Reflect.get(Object(error), "stderr")),
      };
    },
  );
}

async function hooked(
  command: string,
  { env, body }: { env: Record<string, string>; body: string },
): Promise<{ code: number | null; output: string }> {
  const hook = spawn(command, ["hook", "Stop"], {
    env: { PATH: process.env.PATH ?? "", ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [hook.stdout, hook.stderr]) {
    stream.setEncoding("utf8").on("data", (said: string) => {
      output += said;
    });
  }
  hook.stdin.end(body);
  const [code] = (await once(hook, "close")) as [number | null];
  return { code, output };
}

describe("FileAgentPluginAdapter", () => {
  let root: string;
  let folder: string;
  let executable: string;

  beforeEach(async () => {
    root = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-agent-plugin-")),
    );
    folder = join(root, "agent-plugin");
    const app = join(root, "Verdikt's app", "Contents");
    await mkdir(app, { recursive: true });
    executable = join(app, "Verdikt Helper");
    await writeFile(
      executable,
      `#!/bin/sh\n[ "$ELECTRON_RUN_AS_NODE" = 1 ] || exit 9\nexec '${process.execPath}' "$@"\n`,
    );
    await chmod(executable, 0o755);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("keeps its folder private and its command executable", async () => {
    await new FileAgentPluginAdapter({
      folder,
      executable,
      client: null,
    }).ensure();

    expect((await stat(folder)).mode & 0o777).toBe(0o700);
    expect((await stat(join(folder, AGENT_COMMAND_PATH))).mode & 0o777).toBe(
      0o755,
    );
    expect(
      (await stat(join(folder, AGENT_COMMAND_SCRIPT_PATH))).mode & 0o777,
    ).toBe(0o644);
  });

  it("tries again on the next ensure after a write failed", async () => {
    await writeFile(folder, "a file where the folder goes");
    const plugin = new FileAgentPluginAdapter({
      folder,
      executable,
      client: null,
    });

    await expect(plugin.ensure()).rejects.toThrow(/EEXIST|ENOTDIR/u);
    await rm(folder);

    await expect(plugin.ensure()).resolves.toMatchObject({ folder });
  });

  it("puts verdikt in the folder Claude Code adds to the PATH, run by the app's executable with the client of the app", async () => {
    const client = join(root, "it's the client.cjs");
    await writeFile(client, "console.log(process.argv.slice(2).join('|'));\n");

    const written = await new FileAgentPluginAdapter({
      folder,
      executable,
      client,
    }).ensure();

    expect(written?.commandFolder).toBe(join(folder, "bin"));
    await expect(
      run("verdikt", {
        args: ["task", "list"],
        env: { PATH: `${written?.commandFolder ?? ""}:/usr/bin:/bin` },
      }),
    ).resolves.toEqual({ code: 0, stdout: "task|list\n", stderr: "" });
  });

  it("writes no verdikt while the client of the app is unknown", async () => {
    const written = await new FileAgentPluginAdapter({
      folder,
      executable,
      client: null,
    }).ensure();

    expect(written?.commandFolder).toBeNull();
    await expect(stat(join(folder, "bin"))).rejects.toThrow("ENOENT");
  });

  describe("its command", () => {
    let receiver: NodeHttpHookReceiverAdapter;
    let url: string;
    let frictions: FrictionArrival[];
    let reports: HookReport[];
    let command: string;
    let fails: boolean;
    let reply: ToolReply;
    let told: (readonly string[])[];
    let leaves: AbortSignal[];

    beforeEach(async () => {
      frictions = [];
      reports = [];
      fails = false;
      reply = { code: 0, out: "", err: "" };
      told = [];
      leaves = [];
      receiver = new NodeHttpHookReceiverAdapter();
      url = await receiver.listen({
        commandOf: () => null,
        onReport: (report) => {
          reports.push(report);
        },
        onFriction: (arrival) => {
          if (arrival.text.trim() === "") {
            return {
              accepted: false,
              refusal: "Write the friction in one sentence.",
              reason: "invalid",
            };
          }
          frictions.push(arrival);
          return { accepted: true, refusal: null };
        },
        onDiagnostics: () =>
          fails
            ? Promise.reject(new Error("no diagnostics"))
            : Promise.resolve("## Versions\né"),
        onTool: async (_token, { words, left }) => {
          told.push(words);
          leaves.push(left);
          if (fails) {
            throw new Error("no tool");
          }
          if (words[0] === "wait") {
            await once(left, "abort");
          }
          return reply;
        },
        onLabel: ({ text }) =>
          Promise.resolve({
            passed: text === "client=acme",
            text: `${text} was given`,
          }),
        onFlowCheck: ({ name }) =>
          fails
            ? Promise.reject(new Error("no flow"))
            : Promise.resolve(
                name === "good"
                  ? {
                      checked: true,
                      passed: true,
                      text: "/good passes the check.",
                    }
                  : {
                      checked: true,
                      passed: false,
                      text: "/bad cannot be launched.",
                    },
              ),
        onOutput: () =>
          Promise.resolve({
            accepted: false,
            refusal:
              "Only a step of a flow records outputs: this session runs none.",
            reason: "undeclared",
          }),
      });
      receiver.admit(TOKEN);
      const written = await new FileAgentPluginAdapter({
        folder,
        executable,
        client: null,
      }).ensure();
      command = written?.command ?? "";
    });

    afterEach(async () => {
      await receiver.close();
    });

    const session = (): Record<string, string> => ({
      VERDIKT_HOOK_URL: url,
      VERDIKT_HOOK_TOKEN: TOKEN,
    });

    it("reports the friction, its words joined by a space, through the app's executable in Node mode", async () => {
      await expect(
        run(command, {
          args: ["friction", "pnpm test:one", "ignores the filter"],
          env: session(),
        }),
      ).resolves.toEqual({
        code: 0,
        stdout: `${REPORTED_MESSAGE}\n`,
        stderr: "",
      });

      expect(frictions).toEqual([
        { token: TOKEN, text: "pnpm test:one ignores the filter" },
      ]);
    });

    it("tells Verdikt what a hook of the agent read, without a word of its own", async () => {
      await expect(
        hooked(command, { env: session(), body: '{"session_id":"abc"}' }),
      ).resolves.toEqual({ code: 0, output: "" });

      expect(reports).toMatchObject([
        { token: TOKEN, event: "Stop", body: { session_id: "abc" } },
      ]);
    });

    it("never fails a hook, whether Verdikt is gone or the session has ended", async () => {
      receiver.revoke(TOKEN);
      const env = session();

      await expect(hooked(command, { env, body: "{}" })).resolves.toEqual({
        code: 0,
        output: "",
      });
      await receiver.close();
      await expect(hooked(command, { env, body: "{}" })).resolves.toEqual({
        code: 0,
        output: "",
      });
      expect(reports).toEqual([]);
    });

    it("keeps its command off the PATH, so another verdikt there neither hides it nor is hidden by it", async () => {
      const elsewhere = join(root, "elsewhere");
      await mkdir(elsewhere);
      await writeFile(
        join(elsewhere, "verdikt"),
        "#!/bin/sh\necho another verdikt\n",
      );
      await chmod(join(elsewhere, "verdikt"), 0o755);

      expect(command).toBe(join(folder, AGENT_COMMAND_PATH));
      expect(AGENT_COMMAND_PATH.startsWith("bin/")).toBe(false);
      await expect(
        run(command, {
          args: ["friction", "slow"],
          env: { ...session(), PATH: `${elsewhere}:${process.env.PATH ?? ""}` },
        }),
      ).resolves.toEqual({
        code: 0,
        stdout: `${REPORTED_MESSAGE}\n`,
        stderr: "",
      });
      expect(frictions).toEqual([{ token: TOKEN, text: "slow" }]);
    });

    it("prints the refusal and fails when Verdikt refuses the sentence", async () => {
      await expect(
        run(command, { args: ["friction", "  "], env: session() }),
      ).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: "Write the friction in one sentence.\n",
      });
    });

    it("fails when the session has ended", async () => {
      receiver.revoke(TOKEN);

      await expect(
        run(command, { args: ["friction", "slow"], env: session() }),
      ).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: `${ENDED_SESSION_MESSAGE}\n`,
      });
    });

    it("fails outside a Verdikt session", async () => {
      await expect(
        run(command, { args: ["friction", "slow"], env: {} }),
      ).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: `${OUTSIDE_SESSION_MESSAGE}\n`,
      });
    });

    it("fails when Verdikt does not answer", async () => {
      await receiver.close();

      await expect(
        run(command, { args: ["friction", "slow"], env: session() }),
      ).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: `${UNREACHABLE_MESSAGE}\n`,
      });
    });

    it("labels the task of its session, with the word set or without it", async () => {
      for (const words of [["set", "client=acme"], ["client=acme"]]) {
        await expect(
          run(command, { args: ["label", ...words], env: session() }),
        ).resolves.toMatchObject({
          code: 0,
          stdout: "client=acme was given\n",
        });
      }
      await expect(
        run(command, { args: ["label", "set"], env: session() }),
      ).resolves.toMatchObject({ code: 1, stderr: "set was given\n" });
      await expect(
        run(command, { args: ["label"], env: session() }),
      ).resolves.toMatchObject({ code: 2 });
    });

    it("prints the diagnostics of its session", async () => {
      await expect(
        run(command, { args: ["diagnostics"], env: session() }),
      ).resolves.toEqual({ code: 0, stdout: "## Versions\né\n", stderr: "" });
    });

    it("says when the diagnostics could not be gathered", async () => {
      fails = true;

      await expect(
        run(command, { args: ["diagnostics"], env: session() }),
      ).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: "Verdikt could not gather the diagnostics (HTTP 500).\n",
      });
    });

    function tool(...args: string[]) {
      return run(command, { args: ["tool", ...args], env: session() });
    }

    function check(name: string) {
      return run(command, { args: ["flow", "check", name], env: session() });
    }

    it("prints the check of a flow, and fails on one that cannot be launched", async () => {
      await expect(check("good")).resolves.toEqual({
        code: 0,
        stdout: "/good passes the check.\n",
        stderr: "",
      });
      await expect(check("bad")).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: "/bad cannot be launched.\n",
      });
      fails = true;
      await expect(check("good")).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: "Verdikt could not check the flow (HTTP 500).\n",
      });
    });

    it("gathers nothing for a session that has ended, or outside one", async () => {
      receiver.revoke(TOKEN);

      await expect(
        run(command, { args: ["diagnostics"], env: session() }),
      ).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: `${ENDED_SESSION_MESSAGE}\n`,
      });
      await expect(
        run(command, { args: ["diagnostics"], env: {} }),
      ).resolves.toEqual({
        code: 1,
        stdout: "",
        stderr: `${OUTSIDE_SESSION_MESSAGE}\n`,
      });
    });

    it.each([{ args: [] }, { args: ["complain", "slow"] }])(
      "prints its usage for $args",
      async ({ args }) => {
        await expect(run(command, { args, env: session() })).resolves.toEqual({
          code: 2,
          stdout: "",
          stderr: `${AGENT_COMMAND_USAGE}\n`,
        });
      },
    );

    it("prints its help without Verdikt, with the line about the tools", async () => {
      await receiver.close();

      await expect(run(command, { args: ["help"], env: {} })).resolves.toEqual({
        code: 0,
        stdout: `${AGENT_COMMAND_HELP}\n`,
        stderr: "",
      });
      expect(AGENT_COMMAND_HELP).toMatch(
        /^tool +Scripts of this project you can run: find, read, run\.$/mu,
      );
      expect(AGENT_COMMAND_HELP).toContain(
        'To write one: "$VERDIKT_COMMAND" tool guide\n',
      );
    });

    describe("tool", () => {
      it("sends its words as they are, then prints the result, the log and the code of the reply", async () => {
        reply = { code: 5, out: '{"a": 1}', err: "go still runs." };

        await expect(
          tool("run", "go", "--said", 'a "b"', "--", "é"),
        ).resolves.toEqual({
          code: 5,
          stdout: '{"a": 1}\n',
          stderr: "go still runs.\n",
        });
        expect(told).toEqual([["run", "go", "--said", 'a "b"', "--", "é"]]);
      });

      it("fails when Verdikt breaks, and once its session has ended", async () => {
        fails = true;
        await expect(tool("list")).resolves.toEqual({
          code: 1,
          stdout: "",
          stderr: "Verdikt could not answer (HTTP 500).\n",
        });
        receiver.revoke(TOKEN);
        await expect(tool("list")).resolves.toEqual({
          code: 1,
          stdout: "",
          stderr: `${ENDED_SESSION_MESSAGE}\n`,
        });
      });

      it("ends with 4 when Verdikt cannot be reached, and says when a sandbox is why", async () => {
        await receiver.close();

        await expect(tool("list")).resolves.toEqual({
          code: 4,
          stdout: "",
          stderr: `${UNREACHABLE_MESSAGE}\n`,
        });
        await expect(
          run(command, {
            args: ["tool", "list"],
            env: { ...session(), CODEX_SANDBOX_NETWORK_DISABLED: "1" },
          }),
        ).resolves.toEqual({
          code: 4,
          stdout: "",
          stderr: `${SANDBOXED_MESSAGE}\n`,
        });
      });

      it("ends with 4 when Verdikt stops in the middle of its answer", async () => {
        const stopping = createServer((_request, response) => {
          response.write(" ", () => response.destroy());
        });
        stopping.listen(0, "127.0.0.1");
        await once(stopping, "listening");
        onTestFinished(() => {
          stopping.close();
        });
        const address = stopping.address();
        const port = typeof address === "object" ? address?.port : null;

        await expect(
          run(command, {
            args: ["tool", "run", "go"],
            env: {
              ...session(),
              VERDIKT_HOOK_URL: `http://127.0.0.1:${String(port)}`,
            },
          }),
        ).resolves.toEqual({
          code: 4,
          stdout: "",
          stderr: `${UNREACHABLE_MESSAGE}\n`,
        });
      });

      it("lets Verdikt know when the agent interrupts it", async () => {
        const running = spawn(command, ["tool", "wait", "a-call"], {
          env: { PATH: process.env.PATH ?? "", ...session() },
          stdio: "ignore",
        });
        const exited = once(running, "exit");
        await vi.waitFor(() => {
          expect(leaves).toHaveLength(1);
        });
        expect(leaves[0]?.aborted).toBe(false);

        running.kill("SIGINT");
        await exited;

        await vi.waitFor(() => {
          expect(leaves[0]?.aborted).toBe(true);
        });
      });
    });

    describe("output", () => {
      const CHANNEL = "a-token-of-a-script-step";
      const REFUSAL = "Write an output as key=value.";
      let outputs: string[];
      let answers: OnAnswerArrival;
      let answered: unknown[];

      beforeEach(() => {
        outputs = [];
        answered = [];
        answers = (text) => {
          const answer: unknown = JSON.parse(text);
          answered.push(answer);
          return Promise.resolve(
            text.includes('"choice":"late"')
              ? {
                  accepted: false,
                  refusal: "This ask is already answered.",
                  reason: "closed",
                }
              : { accepted: true, refusal: null },
          );
        };
        receiver.admitChannel(CHANNEL, {
          onCommand: null,
          onLabel: null,
          onOutput: (text) => {
            if (text.startsWith("1st")) {
              return { accepted: false, refusal: REFUSAL, reason: "invalid" };
            }
            outputs.push(text);
            return { accepted: true, refusal: null };
          },
          onAnswer: answers,
          onTool: null,
        });
      });

      const step = (): Record<string, string> => ({
        VERDIKT_HOOK_URL: url,
        VERDIKT_HOOK_TOKEN: CHANNEL,
      });

      it("records each key=value of a script step, in order and without a word", async () => {
        await expect(
          run(command, {
            args: ["output", "pr_url=https://example.test/pr/1", "outcome=ok"],
            env: step(),
          }),
        ).resolves.toEqual({ code: 0, stdout: "", stderr: "" });

        expect(outputs).toEqual([
          "pr_url=https://example.test/pr/1",
          "outcome=ok",
        ]);
      });

      it("prints the refusal and fails at the first output Verdikt refuses", async () => {
        await expect(
          run(command, {
            args: ["output", "1st=a", "outcome=ok"],
            env: step(),
          }),
        ).resolves.toEqual({
          code: 1,
          stdout: "",
          stderr: `${REFUSAL}\n`,
        });
        expect(outputs).toEqual([]);
      });

      it("prints why a session's output was refused, from a session", async () => {
        await expect(
          run(command, { args: ["output", "a=b"], env: session() }),
        ).resolves.toEqual({
          code: 1,
          stdout: "",
          stderr:
            "Only a step of a flow records outputs: this session runs none.\n",
        });
      });

      it("sends a flow answer as JSON, with who answered, through what and their note", async () => {
        await expect(
          run(command, {
            args: [
              "flow",
              "answer",
              "--ask",
              "run-1/3",
              "--choice",
              "careful",
              "--by",
              "Ada",
              "--via",
              "Slack",
              "--note",
              "ship it",
            ],
            env: step(),
          }),
        ).resolves.toEqual({
          code: 0,
          stdout: `${ANSWERED_MESSAGE}\n`,
          stderr: "",
        });

        expect(answered).toEqual([
          {
            ask: "run-1/3",
            choice: "careful",
            by: "Ada",
            via: "Slack",
            note: "ship it",
          },
        ]);
      });

      it("prints why a flow answer was refused, and its usage without --ask or --choice", async () => {
        await expect(
          run(command, {
            args: ["flow", "answer", "--ask", "run-1/3", "--choice", "late"],
            env: step(),
          }),
        ).resolves.toEqual({
          code: 1,
          stdout: "",
          stderr: "This ask is already answered.\n",
        });
        await expect(
          run(command, {
            args: ["flow", "answer", "--choice", "careful"],
            env: step(),
          }),
        ).resolves.toEqual({
          code: 2,
          stdout: "",
          stderr: `${AGENT_COMMAND_USAGE}\n`,
        });
      });

      it("prints its usage when no output is given", async () => {
        await expect(
          run(command, { args: ["output"], env: step() }),
        ).resolves.toEqual({
          code: 2,
          stdout: "",
          stderr: `${AGENT_COMMAND_USAGE}\n`,
        });
      });
    });
  });
});
