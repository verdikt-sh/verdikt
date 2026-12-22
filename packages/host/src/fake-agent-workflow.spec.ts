import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fakeAgent } from "@repo/host/test/process-probe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TEST_TIMEOUT_MS = 15_000;
const CONVERSATION = "7c2e9a10-4b3d-4e2f-9a1b-3c4d5e6f7a80";
const COPY = "/data/workflows/run-1-0/workflow.js";
const EVENTS = ["Stop", "PostToolUse"] as const;

type Received = { event: string; body: Record<string, unknown> };

type Agent = { child: ChildProcess; output: () => string };

function type(agent: Agent, line: string): void {
  agent.child.stdin?.write(`${line}\n`);
}

describe("the fake claude's Workflow tool", () => {
  let directory: string;
  let server: Server;
  let base: string;
  let received: Received[];
  let agents: ChildProcess[];

  beforeEach(async () => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "verdikt-workflow-")));
    received = [];
    agents = [];
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        received.push({
          event: (request.url ?? "").replace("/hook/", ""),
          body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
            string,
            unknown
          >,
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

  function settings(): string {
    return JSON.stringify({
      hooks: Object.fromEntries(
        EVENTS.map((event) => [
          event,
          [{ hooks: [{ type: "http", url: `${base}/hook/${event}` }] }],
        ]),
      ),
    });
  }

  function startAgent(): Agent {
    const child = spawn(
      process.execPath,
      [
        fakeAgent,
        "pty",
        join(directory, "agents.log"),
        "--session-id",
        CONVERSATION,
        "--settings",
        settings(),
        "--",
        `Call the Workflow tool once, with scriptPath "${COPY}" and no args.`,
      ],
      {
        cwd: directory,
        env: {
          ...process.env,
          FAKE_AGENT_MODE: "echo",
          FAKE_AGENT_CONVERSATION: "keep",
          HOME: join(directory, "home"),
          CLAUDE_CONFIG_DIR: join(directory, "config"),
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

  function conversationFolder(): string {
    return join(
      directory,
      "config",
      "projects",
      directory.replaceAll(/[^a-zA-Z0-9]/gu, "-"),
      CONVERSATION,
    );
  }

  function journal(runId: string): unknown[] {
    return readFileSync(
      join(
        conversationFolder(),
        "subagents",
        "workflows",
        runId,
        "journal.jsonl",
      ),
      "utf8",
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as unknown);
  }

  function summary(runId: string): unknown {
    return JSON.parse(
      readFileSync(
        join(conversationFolder(), "workflows", `${runId}.json`),
        "utf8",
      ),
    ) as unknown;
  }

  async function ready(): Promise<Agent> {
    const agent = startAgent();
    await vi.waitFor(() => {
      expect(agent.output()).toContain("fake claude");
    });
    return agent;
  }

  it(
    "starts a workflow: writes the journal of its phases' agents under the conversation of CLAUDE_CONFIG_DIR, then posts the Workflow call and a Stop while it runs",
    async () => {
      const agent = await ready();

      type(agent, "workflow-start wf_1 Explore:2,Verify:1");

      await vi.waitFor(() => {
        expect(agent.output()).toContain("workflow-started:wf_1\r\n");
      });
      expect(journal("wf_1")).toEqual([
        {
          type: "started",
          agentId: "wf_1-1",
          label: "Explore 1",
          phase: "Explore",
        },
        {
          type: "started",
          agentId: "wf_1-2",
          label: "Explore 2",
          phase: "Explore",
        },
        {
          type: "started",
          agentId: "wf_1-3",
          label: "Verify 1",
          phase: "Verify",
        },
      ]);
      expect(received.map(({ event }) => event)).toEqual([
        "PostToolUse",
        "Stop",
      ]);
      expect(received[0]?.body).toMatchObject({
        session_id: CONVERSATION,
        tool_name: "Workflow",
        tool_input: { scriptPath: COPY },
        tool_response: { status: "async_launched", runId: "wf_1" },
      });
      expect(received[1]?.body).toMatchObject({
        background_tasks: [{ type: "local_workflow", status: "running" }],
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "ends an agent of the workflow with a result line in its journal",
    async () => {
      const agent = await ready();
      type(agent, "workflow-start wf_1 Explore:1");
      await vi.waitFor(() => {
        expect(agent.output()).toContain("workflow-started:wf_1\r\n");
      });

      type(agent, "workflow-agent-done wf_1 wf_1-1");

      await vi.waitFor(() => {
        expect(agent.output()).toContain("workflow-agent-done:wf_1-1\r\n");
      });
      expect(journal("wf_1").at(-1)).toEqual({
        type: "result",
        agentId: "wf_1-1",
      });
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "ends a workflow with its summary, with or without a result, then a Stop whose last line is the step's marker",
    async () => {
      const agent = await ready();

      type(agent, "workflow-end wf_1 shipped");
      await vi.waitFor(() => {
        expect(agent.output()).toContain("workflow-ended:wf_1\r\n");
      });
      type(agent, "workflow-end wf_2");

      await vi.waitFor(() => {
        expect(agent.output()).toContain("workflow-ended:wf_2\r\n");
      });
      expect(summary("wf_1")).toEqual({
        runId: "wf_1",
        status: "completed",
        result: "shipped",
        scriptPath: COPY,
      });
      expect(summary("wf_2")).toEqual({
        runId: "wf_2",
        status: "completed",
        scriptPath: COPY,
      });
      await vi.waitFor(() => {
        expect(received.filter(({ event }) => event === "Stop")).toHaveLength(
          2,
        );
      });
      expect(
        String(received[0]?.body.last_assistant_message).split("\n").at(-1),
      ).toBe("<verdikt-step-done/>");
    },
    TEST_TIMEOUT_MS,
  );
});
