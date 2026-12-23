import {
  chmod,
  type FileHandle,
  mkdir,
  open,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import type {
  LatestWorkflowRunOf,
  PlacedWorkflowScript,
  WorkflowEnd,
  WorkflowJournalLine,
  WorkflowRunEndOf,
  WorkflowRunOf,
  WorkflowRunPort,
} from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import {
  isRunOf,
  journalLineOf,
  latestSummaryOf,
  missingSummaryOf,
  runIdOfSummary,
  workflowEndOf,
  workflowJournalPathOf,
  workflowScriptPathOf,
  workflowsFolderOf,
  workflowSummaryOf,
  workflowSummaryPathOf,
} from "@repo/core/modules/session/adapters/workflow-run/workflow-run.schema";

const READ_ONLY = 0o400;

const WRITABLE = 0o600;

export interface ClaudeWorkflowRunOptions {
  root: string;
}

async function textOf(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function writtenAtOf(path: string): Promise<Date | null> {
  try {
    return (await stat(path)).mtime;
  } catch {
    return null;
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export class ClaudeWorkflowRunAdapter implements WorkflowRunPort {
  public constructor(private readonly options: ClaudeWorkflowRunOptions) {}

  public scriptPathOf(stepRunId: string): string {
    return workflowScriptPathOf(this.options.root, stepRunId);
  }

  public async placeScript({
    stepRunId,
    bytes,
  }: PlacedWorkflowScript): Promise<string> {
    const path = this.scriptPathOf(stepRunId);
    const placed = await textOf(path);
    if (placed === bytes) {
      return path;
    }
    await mkdir(dirname(path), { recursive: true });
    if (placed !== null) {
      await chmod(path, WRITABLE);
    }
    await writeFile(path, bytes, { mode: READ_ONLY });
    await chmod(path, READ_ONLY);
    return path;
  }

  public async removeScript(stepRunId: string): Promise<void> {
    await rm(dirname(this.scriptPathOf(stepRunId)), {
      recursive: true,
      force: true,
    });
  }

  public async discardLeftovers(): Promise<void> {
    await rm(this.options.root, { recursive: true, force: true });
  }

  public async endOf({
    conversation,
    runId,
    since,
  }: WorkflowRunEndOf): Promise<WorkflowEnd> {
    const path = workflowSummaryPathOf(conversation, runId);
    let text: string;
    try {
      if ((await stat(path)).mtime < since) {
        return missingSummaryOf(path);
      }
      text = await readFile(path, "utf8");
    } catch (error) {
      return isMissing(error)
        ? missingSummaryOf(path)
        : {
            kind: "unreadable",
            reason: `its summary at ${path} could not be read: ${String(error)}`,
          };
    }
    return workflowEndOf(text);
  }

  public async latestRunOf({
    conversation,
    scriptPath,
    since,
  }: LatestWorkflowRunOf): Promise<string | null> {
    const folder = workflowsFolderOf(conversation);
    const bytes = await textOf(scriptPath);
    let files: string[];
    try {
      files = await readdir(folder);
    } catch {
      return null;
    }
    const found = await Promise.all(
      files.map(async (file) => {
        const runId = runIdOfSummary(file);
        const path = join(folder, file);
        const writtenAt = runId === null ? null : await writtenAtOf(path);
        if (runId === null || writtenAt === null || writtenAt < since) {
          return null;
        }
        const text = await textOf(path);
        const summary = text === null ? null : workflowSummaryOf(text);
        return summary !== null && isRunOf(summary, { scriptPath, bytes })
          ? { runId, writtenAt: writtenAt.getTime() }
          : null;
      }),
    );
    return latestSummaryOf(found);
  }

  public async journalOf({
    conversation,
    runId,
  }: WorkflowRunOf): Promise<WorkflowJournalLine[]> {
    let file: FileHandle;
    try {
      file = await open(workflowJournalPathOf(conversation, runId));
    } catch {
      return [];
    }
    const lines: WorkflowJournalLine[] = [];
    try {
      for await (const text of file.readLines()) {
        const line = journalLineOf(text);
        if (line !== null) {
          lines.push(line);
        }
      }
    } catch {
      return lines;
    } finally {
      await file.close();
    }
    return lines;
  }
}
