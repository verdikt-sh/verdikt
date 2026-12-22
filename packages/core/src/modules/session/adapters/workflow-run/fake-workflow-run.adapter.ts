import { dirname } from "node:path";

import type {
  LatestWorkflowRunOf,
  PlacedWorkflowScript,
  WorkflowEnd,
  WorkflowJournalLine,
  WorkflowRunOf,
  WorkflowRunPort,
} from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import {
  isRunOf,
  journalLineOf,
  missingSummaryOf,
  runIdOfSummary,
  workflowEndOf,
  workflowJournalPathOf,
  workflowScriptPathOf,
  workflowsFolderOf,
  workflowSummaryOf,
  workflowSummaryPathOf,
} from "@repo/core/modules/session/adapters/workflow-run/workflow-run.schema";

const FAKE_ROOT = "/fake/verdikt/workflows";

export class FakeWorkflowRunAdapter implements WorkflowRunPort {
  private readonly scripts = new Map<string, string>();
  private readonly files = new Map<string, string>();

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

  public endOf({ conversation, runId }: WorkflowRunOf): Promise<WorkflowEnd> {
    const path = workflowSummaryPathOf(conversation, runId);
    const text = this.files.get(path);
    return Promise.resolve(
      text === undefined ? missingSummaryOf(path) : workflowEndOf(text),
    );
  }

  public latestRunOf({
    conversation,
    scriptPath,
  }: LatestWorkflowRunOf): Promise<string | null> {
    const folder = workflowsFolderOf(conversation);
    const bytes = this.scripts.get(scriptPath) ?? null;
    const found = [...this.files].flatMap(([path, text]) => {
      const runId =
        dirname(path) === folder
          ? runIdOfSummary(path.slice(folder.length + 1))
          : null;
      const summary = runId === null ? null : workflowSummaryOf(text);
      return summary !== null && isRunOf(summary, { scriptPath, bytes })
        ? [runId]
        : [];
    });
    return Promise.resolve(found.at(-1) ?? null);
  }

  public journalOf({
    conversation,
    runId,
  }: WorkflowRunOf): Promise<WorkflowJournalLine[]> {
    const text = this.files.get(workflowJournalPathOf(conversation, runId));
    return Promise.resolve(
      (text ?? "").split("\n").flatMap((line) => {
        const read = journalLineOf(line);
        return read === null ? [] : [read];
      }),
    );
  }

  public write(path: string, content: string): void {
    this.files.set(path, content);
  }

  public scriptOf(path: string): string | null {
    return this.scripts.get(path) ?? null;
  }
}
