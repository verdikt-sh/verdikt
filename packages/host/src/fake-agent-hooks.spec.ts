import { type ChildProcess, spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fakeAgent } from "@repo/host/test/process-probe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_TIMEOUT_MS = 15_000;
const TOKEN = "a-token-only-the-environment-holds";
const CONVERSATION = "4b1f6c1e-8d3a-4c55-9a6e-2f0f6f3f8a10";
const EVENTS = [
  "Stop",
  "PreToolUse",
  "PostToolUse",
  "UserPromptExpansion",
] as const;

type Received = {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
  bytes: number;
};

type Agent = { child: ChildProcess; output: () => string };

function type(agent: Agent, line: string): void {
  agent.child.stdin?.write(`${line}\n`);
}

describe("the fake claude's hooks", () => {
  let directory: string;
  let server: Server;
  let base: string;
  let received: Received[];
  let agents: ChildProcess[];

  beforeEach(async () => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-hooks-")));
    received = [];
    agents = [];
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        received.push({
          method: request.method ?? "",
          url: request.url ?? "",
          headers: request.headers,
          body: JSON.parse(text) as Record<string, unknown>,
          bytes: Buffer.byteLength(text),
        });
        response.end();
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterEach(async () => {
    for (const child of agents) child.kill("SIGKILL");
    await new Promise((resolve) => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  });

  function settings(headers: Record<string, string>): string {
    return JSON.stringify({
      hooks: Object.fromEntries(
        EVENTS.map((event) => [
          event,
          [
            {
              hooks: [
                {
                  type: "http",
                  url: `${base}/hook/${event}`,
                  headers,
                  allowedEnvVars: ["VERDIKT_HOOK_TOKEN"],
                  timeout: 2,
                },
              ],
            },
          ],
        ]),
      ),
    });
  }

  function startAgent(args: string[], env: Record<string, string> = {}): Agent {
    const child = spawn(
      process.execPath,
      [fakeAgent, "pty", join(directory, "agents.log"), ...args],
      {
        cwd: directory,
        env: {
          ...process.env,
          VERDIKT_HOOK_TOKEN: TOKEN,
          SECRET: "kept",
          ...env,
        },
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    agents.push(child);
    let output = "";
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      output += chunk;
    });
    return { child, output: () => output };
  }

  function keeping(flag: "--session-id" | "--resume"): Agent {
    return startAgent(
      [
        flag,
        CONVERSATION,
        "--settings",
        settings({ Authorization: "Bearer $VERDIKT_HOOK_TOKEN" }),
      ],
      {
        FAKE_AGENT_CONVERSATION: "keep",
        HOME: join(directory, "home"),
        CLAUDE_CONFIG_DIR: "",
      },
    );
  }

  function fileOf(): string {
    return join(
      directory,
      "home",
      ".claude",
      "projects",
      directory.replaceAll(/[^a-zA-Z0-9]/gu, "-"),
      `${CONVERSATION}.jsonl`,
    );
  }

  function signedAgent(): Agent {
    return startAgent([
      "--session-id",
      CONVERSATION,
      "--settings",
      settings({ Authorization: "Bearer $VERDIKT_HOOK_TOKEN" }),
      "--",
      "Fix the login",
    ]);
  }

  it(
    "posts a hook to the URL its --settings declares, signed with the token of its environment, for its conversation",
    async () => {
      const agent = signedAgent();
      await vi.waitFor(() => {
        expect(agent.output()).toContain("fake claude");
      });

      type(agent, "hook Stop");

      await vi.waitFor(
        () => {
          expect(agent.output()).toContain("hooked:Stop:200");
        },
        { timeout: TEST_TIMEOUT_MS },
      );
      expect(received).toHaveLength(1);
      const [stop] = received;
      expect(stop).toMatchObject({ method: "POST", url: "/hook/Stop" });
      expect(stop?.headers).toMatchObject({
        authorization: `Bearer ${TOKEN}`,
        "content-type": "application/json",
        host: new URL(base).host,
      });
      expect(stop?.headers).not.toHaveProperty("origin");
      expect(stop?.body).toEqual({
        session_id: CONVERSATION,
        hook_event_name: "Stop",
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "adds the fields typed after the event, and takes the conversation it resumes",
    async () => {
      const agent = startAgent([
        "--resume",
        CONVERSATION,
        "--settings",
        settings({ Authorization: "Bearer $VERDIKT_HOOK_TOKEN" }),
      ]);

      type(agent, 'hook PreToolUse {"tool_name":"Bash","tool_use_id":"t1"}');

      await vi.waitFor(
        () => {
          expect(agent.output()).toContain("hooked:PreToolUse:200");
        },
        { timeout: TEST_TIMEOUT_MS },
      );
      expect(received[0]?.body).toEqual({
        session_id: CONVERSATION,
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_use_id: "t1",
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "posts a skill typed in a prompt as the versioned UserPromptExpansion its --settings declares",
    async () => {
      const agent = signedAgent();

      type(
        agent,
        'hook UserPromptExpansion {"expansion_type":"slash_command","command_name":"review","command_source":"projectSettings","prompt_id":"p1"}',
      );

      await vi.waitFor(
        () => {
          expect(agent.output()).toContain("hooked:UserPromptExpansion:200");
        },
        { timeout: TEST_TIMEOUT_MS },
      );
      expect(received[0]?.url).toBe("/hook/UserPromptExpansion");
      expect(received[0]?.body).toEqual({
        session_id: CONVERSATION,
        hook_event_name: "UserPromptExpansion",
        expansion_type: "slash_command",
        command_name: "review",
        command_source: "projectSettings",
        prompt_id: "p1",
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "reads only the variables a hook allows into its headers",
    async () => {
      const agent = startAgent([
        "--session-id",
        CONVERSATION,
        "--settings",
        settings({
          Authorization: "Bearer ${VERDIKT_HOOK_TOKEN}",
          X: "$SECRET",
        }),
      ]);

      type(agent, "hook Stop");

      await vi.waitFor(
        () => {
          expect(agent.output()).toContain("hooked:Stop:200");
        },
        { timeout: TEST_TIMEOUT_MS },
      );
      expect(received[0]?.headers).toMatchObject({
        authorization: `Bearer ${TOKEN}`,
        x: "",
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "posts nothing for an event its --settings does not declare, nor without --settings",
    async () => {
      const declared = signedAgent();
      const bare = startAgent(["--session-id", CONVERSATION]);

      type(declared, "hook Notification");
      type(bare, "hook Stop");

      await vi.waitFor(
        () => {
          expect(declared.output()).toContain("hooked:Notification:none");
          expect(bare.output()).toContain("hooked:Stop:none");
        },
        { timeout: TEST_TIMEOUT_MS },
      );
      expect(received).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "posts a body of the size asked, and a flood of tool pairs in order",
    async () => {
      const agent = signedAgent();

      type(agent, "hook-big Stop 100000");
      await vi.waitFor(
        () => {
          expect(agent.output()).toContain("hooked:Stop:200");
        },
        { timeout: TEST_TIMEOUT_MS },
      );
      type(agent, "hook-flood 3 64");
      await vi.waitFor(
        () => {
          expect(agent.output()).toContain("flooded:3");
        },
        { timeout: TEST_TIMEOUT_MS },
      );

      expect(received[0]?.bytes).toBeGreaterThan(100_000);
      expect(received.slice(1).map(({ url }) => url)).toEqual([
        "/hook/PreToolUse",
        "/hook/PostToolUse",
        "/hook/PreToolUse",
        "/hook/PostToolUse",
        "/hook/PreToolUse",
        "/hook/PostToolUse",
      ]);
      expect(received[2]?.body).toMatchObject({ tool_use_id: "flood-0" });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "posts a hook after the delay asked, once the line typed is long gone",
    async () => {
      const agent = signedAgent();

      type(agent, "hook-later 300 Stop");
      expect(received).toEqual([]);
      await vi.waitFor(
        () => {
          expect(agent.output()).toContain("hooked:Stop:200");
        },
        { timeout: TEST_TIMEOUT_MS },
      );

      expect(received.map(({ url }) => url)).toEqual(["/hook/Stop"]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "writes a file as the Write tool would, then posts its PostToolUse with the absolute path",
    async () => {
      const agent = signedAgent();
      await vi.waitFor(() => {
        expect(agent.output()).toContain("fake claude");
      });

      type(agent, "tool-write docs/rate-limits.md");

      await vi.waitFor(
        () => {
          expect(agent.output()).toContain("hooked:PostToolUse:200");
        },
        { timeout: TEST_TIMEOUT_MS },
      );
      const path = join(directory, "docs", "rate-limits.md");
      const content = readFileSync(path, "utf8");
      expect(agent.output()).toContain("written:docs/rate-limits.md");
      expect(content).toBe("# rate-limits.md\n\nWritten by the fake agent.\n");
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({ url: "/hook/PostToolUse" });
      expect(received[0]?.body).toEqual({
        session_id: CONVERSATION,
        hook_event_name: "PostToolUse",
        tool_name: "Write",
        tool_use_id: "tool-write-docs/rate-limits.md",
        tool_input: { file_path: path, content },
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "crashes with the code 1 and posts no SessionEnd",
    async () => {
      const agent = signedAgent();
      const exited = new Promise<number | null>((resolve) => {
        agent.child.once("exit", resolve);
      });

      type(agent, "crash");

      expect(await exited).toBe(1);
      expect(received).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  describe("with FAKE_AGENT_CONVERSATION=keep", () => {
    it(
      "writes its conversation and a tool result under the config folder of its HOME, and reports where",
      async () => {
        const agent = keeping("--session-id");
        await vi.waitFor(
          () => {
            expect(agent.output()).toContain("fake claude");
          },
          { timeout: TEST_TIMEOUT_MS },
        );

        type(agent, "hook Stop");

        await vi.waitFor(
          () => {
            expect(agent.output()).toContain("hooked:Stop:200");
          },
          { timeout: TEST_TIMEOUT_MS },
        );
        expect(received[0]?.body).toEqual({
          session_id: CONVERSATION,
          hook_event_name: "Stop",
          transcript_path: fileOf(),
        });
        expect(readFileSync(fileOf(), "utf8")).toContain(CONVERSATION);
        expect(
          existsSync(
            join(fileOf(), "..", CONVERSATION, "tool-results", "fake.txt"),
          ),
        ).toBe(true);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "says it found no conversation and exits with 1 when it resumes one that is gone, and adds to one that is there",
      async () => {
        const missing = keeping("--resume");
        const exited = new Promise<number | null>((resolve) => {
          missing.child.once("exit", resolve);
        });

        expect(await exited).toBe(1);
        expect(missing.output()).toContain(
          `No conversation found with session ID: ${CONVERSATION}`,
        );
        const first = keeping("--session-id");
        await vi.waitFor(
          () => {
            expect(first.output()).toContain("fake claude");
          },
          { timeout: TEST_TIMEOUT_MS },
        );
        first.child.kill("SIGKILL");
        const resumed = keeping("--resume");
        await vi.waitFor(
          () => {
            expect(resumed.output()).toContain("fake claude");
          },
          { timeout: TEST_TIMEOUT_MS },
        );
        expect(readFileSync(fileOf(), "utf8")).toContain("resumed");
      },
      TEST_TIMEOUT_MS,
    );
  });
});
