import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { ConversationPlace } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { ClaudeWorkflowRunAdapter } from "@repo/core/modules/session/adapters/workflow-run/claude-workflow-run.adapter";
import { FakeWorkflowRunAdapter } from "@repo/core/modules/session/adapters/workflow-run/fake-workflow-run.adapter";
import type { WorkflowRunPort } from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import { afterEach, describe, expect, it } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const RUN = "wf_9c1d2e3f";
const OTHER_RUN = "wf_0a1b2c3d";
const THIRD_RUN = "wf_7e8f9a0b";
const STEP_RUN = "0190a3c2-7b1e-7c00-9000-000000000001:2";
const SCRIPT = 'export const meta = { name: "ship-deep" };\n';

const COMPLETED_SUMMARY = {
  runId: RUN,
  status: "completed",
  result: { pages: 3 },
  phases: [{ title: "Plan" }],
  workflowProgress: [],
};

interface Runs {
  port: WorkflowRunPort;
  projects: string;
  write: (path: string, content: string) => Promise<void>;
  scriptOf: (path: string) => Promise<string | null>;
  isReadOnly: (path: string) => Promise<boolean>;
  close: () => Promise<void>;
}

async function claudeRuns(): Promise<Runs> {
  const folder = await mkdtemp(join(tmpdir(), "verdikt-workflow-run-"));
  return {
    port: new ClaudeWorkflowRunAdapter({ root: join(folder, "workflows") }),
    projects: join(folder, "claude", "projects"),
    write: async (path, content) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    },
    scriptOf: async (path) => {
      try {
        return await readFile(path, "utf8");
      } catch {
        return null;
      }
    },
    isReadOnly: async (path) => ((await stat(path)).mode & 0o222) === 0,
    close: () => rm(folder, { recursive: true, force: true }),
  };
}

function fakeRuns(): Promise<Runs> {
  const port = new FakeWorkflowRunAdapter();
  return Promise.resolve({
    port,
    projects: "/home/fake/.claude/projects",
    write: (path, content) => {
      port.write(path, content);
      return Promise.resolve();
    },
    scriptOf: (path) => Promise.resolve(port.scriptOf(path)),
    isReadOnly: (path) => Promise.resolve(port.scriptOf(path) !== null),
    close: () => Promise.resolve(),
  });
}

describe.each<[string, () => Promise<Runs>]>([
  ["ClaudeWorkflowRunAdapter", claudeRuns],
  ["FakeWorkflowRunAdapter", fakeRuns],
])("%s keeps the workflow run port's contract", (_name, open) => {
  let runs: Runs;
  let conversation: ConversationPlace;

  async function opened(): Promise<void> {
    runs = await open();
    conversation = {
      conversationId: CONVERSATION,
      file: join(runs.projects, "-work-repo", `${CONVERSATION}.jsonl`),
    };
  }

  function summaryPath(runId: string): string {
    return join(
      runs.projects,
      "-work-repo",
      CONVERSATION,
      "workflows",
      `${runId}.json`,
    );
  }

  afterEach(async () => {
    await runs.close();
  });

  it("places a read-only copy of the frozen script, and places it again at the same path", async () => {
    await opened();

    const path = await runs.port.placeScript({
      stepRunId: STEP_RUN,
      bytes: SCRIPT,
    });

    await expect(runs.scriptOf(path)).resolves.toBe(SCRIPT);
    await expect(runs.isReadOnly(path)).resolves.toBe(true);
    await expect(
      runs.port.placeScript({ stepRunId: STEP_RUN, bytes: SCRIPT }),
    ).resolves.toBe(path);
  });

  it("reads how a run ended from its summary: completed with its result, still running, or stopped with its status", async () => {
    await opened();
    await runs.write(summaryPath(RUN), JSON.stringify(COMPLETED_SUMMARY));
    await runs.write(
      summaryPath(OTHER_RUN),
      JSON.stringify({ ...COMPLETED_SUMMARY, status: "running" }),
    );
    await runs.write(
      summaryPath(THIRD_RUN),
      JSON.stringify({ ...COMPLETED_SUMMARY, status: "failed" }),
    );

    await expect(
      runs.port.endOf({ conversation, runId: RUN }),
    ).resolves.toEqual({ kind: "completed", result: { pages: 3 } });
    await expect(
      runs.port.endOf({ conversation, runId: OTHER_RUN }),
    ).resolves.toEqual({ kind: "running" });
    await expect(
      runs.port.endOf({ conversation, runId: THIRD_RUN }),
    ).resolves.toEqual({ kind: "stopped", status: "failed" });
  });

  it("says why the end of a run without a summary, or whose summary is not readable, can't be read", async () => {
    await opened();
    await runs.write(summaryPath(OTHER_RUN), "{ not json");

    const missing = await runs.port.endOf({ conversation, runId: RUN });
    const broken = await runs.port.endOf({ conversation, runId: OTHER_RUN });

    expect(missing.kind === "unreadable" ? missing.reason : null).toContain(
      `${RUN}.json`,
    );
    expect(broken.kind === "unreadable" ? broken.reason : null).toContain(
      "not JSON",
    );
  });

  it("names where it places the copy of a step run's script before placing it", async () => {
    await opened();

    const path = runs.port.scriptPathOf(STEP_RUN);

    await expect(runs.scriptOf(path)).resolves.toBeNull();
    await expect(
      runs.port.placeScript({ stepRunId: STEP_RUN, bytes: SCRIPT }),
    ).resolves.toBe(path);
  });

  function journalPath(runId: string): string {
    return join(
      runs.projects,
      "-work-repo",
      CONVERSATION,
      "subagents",
      "workflows",
      runId,
      "journal.jsonl",
    );
  }

  it("reads the started and result lines of a run's journal, skipping the others", async () => {
    await opened();
    await runs.write(
      journalPath(RUN),
      [
        JSON.stringify({ type: "launched" }),
        JSON.stringify({
          type: "started",
          key: "v2:1f",
          agentId: "a2e03f85",
          label: "auth",
          phase: "Explore",
        }),
        "{ not json",
        JSON.stringify({ type: "started", agentId: "a0a869ec" }),
        JSON.stringify({
          type: "result",
          key: "v2:1f",
          agentId: "a2e03f85",
          sessionId: CONVERSATION,
          result: { found: 3 },
          toolsUsed: ["Read"],
        }),
        "",
      ].join("\n"),
    );

    await expect(
      runs.port.journalOf({ conversation, runId: RUN }),
    ).resolves.toEqual([
      { type: "started", agentId: "a2e03f85", label: "auth", phase: "Explore" },
      { type: "result", agentId: "a2e03f85" },
    ]);
  });

  it("has an empty journal for a run without one, and skips a line cut at the end of the file", async () => {
    await opened();
    await runs.write(
      journalPath(RUN),
      `${JSON.stringify({
        type: "started",
        agentId: "a2e03f85",
        label: "auth",
        phase: "Explore",
      })}\n{"type":"result","agentId":"a2e0`,
    );

    await expect(
      runs.port.journalOf({ conversation, runId: OTHER_RUN }),
    ).resolves.toEqual([]);
    await expect(
      runs.port.journalOf({ conversation, runId: RUN }),
    ).resolves.toEqual([
      { type: "started", agentId: "a2e03f85", label: "auth", phase: "Explore" },
    ]);
  });

  it("finds the run of a placed copy by its path or by its bytes", async () => {
    await opened();
    const path = await runs.port.placeScript({
      stepRunId: STEP_RUN,
      bytes: SCRIPT,
    });

    await expect(
      runs.port.latestRunOf({ conversation, scriptPath: path }),
    ).resolves.toBeNull();
    await runs.write(
      summaryPath(RUN),
      JSON.stringify({ ...COMPLETED_SUMMARY, script: SCRIPT }),
    );
    await expect(
      runs.port.latestRunOf({ conversation, scriptPath: path }),
    ).resolves.toBe(RUN);
  });
});
