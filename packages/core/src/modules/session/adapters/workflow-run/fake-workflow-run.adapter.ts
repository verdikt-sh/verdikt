import { dirname } from "node:path";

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

interface FakeFile {
  text: string;
  writtenAt: Date;
}

const FAKE_ROOT = "/fake/verdikt/workflows";

export class FakeWorkflowRunAdapter implements WorkflowRunPort {
  private readonly scripts = new Map<string, string>();
  private readonly files = new Map<string, FakeFile>();

  public scriptPathOf(stepRunId: string): string {
    return workflowScriptPathOf(FAKE_ROOT, stepRunId);
  }

  public placeScript({
    stepRunId,
    bytes,
  }: PlacedWorkflowScript): Promise<string> {
    const path = this.scriptPathOf(stepRunId);
    this.scripts.set(path, bytes);
    return Promise.resolve(path);
  }

  public removeScript(stepRunId: string): Promise<void> {
    this.scripts.delete(this.scriptPathOf(stepRunId));
    return Promise.resolve();
  }

  public discardLeftovers(): Promise<void> {
    this.scripts.clear();
    return Promise.resolve();
  }

  public endOf({
    conversation,
    runId,
    since,
  }: WorkflowRunEndOf): Promise<WorkflowEnd> {
    const path = workflowSummaryPathOf(conversation, runId);
    const file = this.files.get(path);
    return Promise.resolve(
      file === undefined || file.writtenAt < since
        ? missingSummaryOf(path)
        : workflowEndOf(file.text),
    );
  }

  public latestRunOf({
    conversation,
    scriptPath,
    since,
  }: LatestWorkflowRunOf): Promise<string | null> {
    const folder = workflowsFolderOf(conversation);
    const bytes = this.scripts.get(scriptPath) ?? null;
    const found = [...this.files].map(([path, { text, writtenAt }]) => {
      const runId =
        dirname(path) === folder
          ? runIdOfSummary(path.slice(folder.length + 1))
          : null;
      const summary = runId === null ? null : workflowSummaryOf(text);
      return runId !== null &&
        writtenAt >= since &&
        summary !== null &&
        isRunOf(summary, { scriptPath, bytes })
        ? { runId, writtenAt: writtenAt.getTime() }
        : null;
    });
    return Promise.resolve(latestSummaryOf(found));
  }

  public journalOf({
    conversation,
    runId,
  }: WorkflowRunOf): Promise<WorkflowJournalLine[]> {
    const file = this.files.get(workflowJournalPathOf(conversation, runId));
    return Promise.resolve(
      (file?.text ?? "").split("\n").flatMap((line) => {
        const read = journalLineOf(line);
        return read === null ? [] : [read];
      }),
    );
  }

  public write(path: string, text: string): void {
    this.files.set(path, { text, writtenAt: new Date() });
  }

  public touch(path: string, writtenAt: Date): void {
    const file = this.files.get(path);
    if (file !== undefined) {
      this.files.set(path, { ...file, writtenAt });
    }
  }

  public scriptOf(path: string): string | null {
    return this.scripts.get(path) ?? null;
  }
}
