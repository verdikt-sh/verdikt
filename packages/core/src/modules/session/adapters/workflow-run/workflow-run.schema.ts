import { dirname, join } from "node:path";

import type { ConversationPlace } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import type {
  WorkflowEnd,
  WorkflowJournalLine,
} from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import { z } from "zod";

export const WORKFLOW_SCRIPT_FILE = "workflow.js";

const SUMMARY_FILE = ".json";

const JOURNAL_FILE = "journal.jsonl";

const COMPLETED = "completed";

const STILL_RUNNING: readonly string[] = [
  "running",
  "pending",
  "queued",
  "in_progress",
];

const journalLineSchema = z.discriminatedUnion("type", [
  z.looseObject({
    type: z.literal("started"),
    agentId: z.string(),
    label: z.string(),
    phase: z.string(),
  }),
  z.looseObject({ type: z.literal("result"), agentId: z.string() }),
]);

const workflowSummarySchema = z.looseObject({
  runId: z.string().nullable().catch(null).optional(),
  status: z.string(),
  result: z.unknown().optional(),
  script: z.string().nullable().catch(null).optional(),
  scriptPath: z.string().nullable().catch(null).optional(),
});

export interface WorkflowSummary {
  status: string;
  result: unknown;
  script: string | null;
  scriptPath: string | null;
}

export function workflowsFolderOf(conversation: ConversationPlace): string {
  return join(
    dirname(conversation.file),
    conversation.conversationId,
    "workflows",
  );
}

export function workflowSummaryPathOf(
  conversation: ConversationPlace,
  runId: string,
): string {
  return join(workflowsFolderOf(conversation), `${runId}${SUMMARY_FILE}`);
}

export function workflowJournalPathOf(
  conversation: ConversationPlace,
  runId: string,
): string {
  return join(
    dirname(conversation.file),
    conversation.conversationId,
    "subagents",
    "workflows",
    runId,
    JOURNAL_FILE,
  );
}

export function journalLineOf(text: string): WorkflowJournalLine | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const read = journalLineSchema.safeParse(body);
  if (!read.success) {
    return null;
  }
  return read.data.type === "started"
    ? {
        type: "started",
        agentId: read.data.agentId,
        label: read.data.label,
        phase: read.data.phase,
      }
    : { type: "result", agentId: read.data.agentId };
}

export function runIdOfSummary(file: string): string | null {
  return file.endsWith(SUMMARY_FILE)
    ? file.slice(0, -SUMMARY_FILE.length)
    : null;
}

type SummaryRead =
  | { kind: "read"; summary: WorkflowSummary }
  | { kind: "unreadable"; reason: string };

function summaryReadOf(text: string): SummaryRead {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { kind: "unreadable", reason: "its summary is not JSON" };
  }
  const read = workflowSummarySchema.safeParse(body);
  if (!read.success) {
    return { kind: "unreadable", reason: "its summary has no readable status" };
  }
  return {
    kind: "read",
    summary: {
      status: read.data.status,
      result: read.data.result ?? null,
      script: read.data.script ?? null,
      scriptPath: read.data.scriptPath ?? null,
    },
  };
}

export function workflowSummaryOf(text: string): WorkflowSummary | null {
  const read = summaryReadOf(text);
  return read.kind === "read" ? read.summary : null;
}

export function workflowEndOf(text: string): WorkflowEnd {
  const read = summaryReadOf(text);
  if (read.kind === "unreadable") {
    return read;
  }
  const { status, result } = read.summary;
  if (status === COMPLETED) {
    return { kind: "completed", result };
  }
  return STILL_RUNNING.includes(status)
    ? { kind: "running" }
    : { kind: "stopped", status };
}

export function missingSummaryOf(path: string): WorkflowEnd {
  return { kind: "unreadable", reason: `it has no summary at ${path}` };
}

export function workflowScriptPathOf(root: string, stepRunId: string): string {
  return join(root, stepRunFolderOf(stepRunId), WORKFLOW_SCRIPT_FILE);
}

export function stepRunFolderOf(stepRunId: string): string {
  return stepRunId.replaceAll(/[^\w-]/gu, "_");
}

export interface SummaryWritten {
  runId: string;
  writtenAt: number;
}

export function latestSummaryOf(
  written: readonly (SummaryWritten | null)[],
): string | null {
  return (
    written
      .filter((summary) => summary !== null)
      .toSorted((one, other) => one.writtenAt - other.writtenAt)
      .at(-1)?.runId ?? null
  );
}

export function isRunOf(
  summary: WorkflowSummary,
  { scriptPath, bytes }: { scriptPath: string; bytes: string | null },
): boolean {
  return (
    summary.scriptPath === scriptPath ||
    (bytes !== null && summary.script === bytes)
  );
}
