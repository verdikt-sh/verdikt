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

export interface LatestWorkflowRunOf {
  conversation: ConversationPlace;
  scriptPath: string;
}

export interface WorkflowRunPort {
  scriptPathOf(stepRunId: string): string;
  placeScript(script: PlacedWorkflowScript): Promise<string>;
  endOf(run: WorkflowRunOf): Promise<WorkflowEnd>;
  latestRunOf(of: LatestWorkflowRunOf): Promise<string | null>;
  journalOf(run: WorkflowRunOf): Promise<WorkflowJournalLine[]>;
}
