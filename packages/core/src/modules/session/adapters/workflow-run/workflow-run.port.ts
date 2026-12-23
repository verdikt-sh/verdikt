import type { ConversationPlace } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import type { WorkflowJournalLine } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.types";
import type {
  WorkflowEnd,
  WorkflowScriptCopy,
} from "@repo/core/modules/session/domain/session/session.types";

export const WORKFLOW_RUN_PORT = Symbol("WORKFLOW_RUN_PORT");

export type { WorkflowEnd, WorkflowJournalLine };

export type PlacedWorkflowScript = WorkflowScriptCopy;

export interface WorkflowRunOf {
  conversation: ConversationPlace;
  runId: string;
}

export interface WorkflowRunEndOf extends WorkflowRunOf {
  since: Date;
}

export interface LatestWorkflowRunOf {
  conversation: ConversationPlace;
  scriptPath: string;
  since: Date;
}

export interface WorkflowRunPort {
  scriptPathOf(stepRunId: string): string;
  placeScript(script: PlacedWorkflowScript): Promise<string>;
  removeScript(stepRunId: string): Promise<void>;
  discardLeftovers(): Promise<void>;
  endOf(run: WorkflowRunEndOf): Promise<WorkflowEnd>;
  latestRunOf(of: LatestWorkflowRunOf): Promise<string | null>;
  journalOf(run: WorkflowRunOf): Promise<WorkflowJournalLine[]>;
}
