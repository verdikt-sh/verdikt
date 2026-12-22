import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { ConversationPlace } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  type PlacedWorkflowScript,
  WORKFLOW_RUN_PORT,
  type WorkflowRunPort,
} from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { WorkflowJournalDomainService } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.domain-service";
import type { WorkflowPhase } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.types";
import type {
  HookFacts,
  WorkflowEnd,
  WorkflowEndInput,
  WorkflowPhasesOf,
} from "@repo/core/modules/session/domain/session/session.types";
import { WorkflowRunStartedEvent } from "@repo/core/modules/session/domain/session/workflow-run-started.event";

export interface WorkflowCallHeard {
  sessionId: string;
  facts: HookFacts;
}

@Injectable()
export class SessionWorkflowRunService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(WORKFLOW_RUN_PORT) private readonly runs: WorkflowRunPort,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: SessionRepositoryPort,
    private readonly events: EventBus,
    private readonly journals: WorkflowJournalDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "session-workflow-run" });
  }

  public placeScript(script: PlacedWorkflowScript): Promise<string> {
    return this.runs.placeScript(script);
  }

  public async heard({ sessionId, facts }: WorkflowCallHeard): Promise<void> {
    const conversation = placeOf(facts.conversationId, facts.conversationFile);
    try {
      const runId =
        facts.workflowRunId ??
        (conversation === null || facts.workflowScriptPath === null
          ? null
          : await this.runs.latestRunOf({
              conversation,
              scriptPath: facts.workflowScriptPath,
            }));
      if (runId !== null) {
        this.events.publish(new WorkflowRunStartedEvent(sessionId, runId));
      }
    } catch (error) {
      this.logger.warn("the run a workflow call started was not found", {
        sessionId,
        err: error,
      });
    }
  }

  public async endOf({
    sessionId,
    runId,
    stepRunId,
  }: WorkflowEndInput): Promise<WorkflowEnd> {
    const conversation = await this.conversationOf(sessionId);
    if (conversation === null) {
      return {
        kind: "unreadable",
        reason: "the step's session has no conversation",
      };
    }
    const found =
      runId ??
      (await this.runs.latestRunOf({
        conversation,
        scriptPath: this.runs.scriptPathOf(stepRunId),
      }));
    return found === null
      ? { kind: "unreadable", reason: "no workflow run of the step was found" }
      : this.runs.endOf({ conversation, runId: found });
  }

  public async phasesOf({
    sessionId,
    runId,
    stepRunning,
  }: WorkflowPhasesOf): Promise<WorkflowPhase[]> {
    const conversation = await this.conversationOf(sessionId);
    if (conversation === null) {
      return [];
    }
    const lines = await this.runs.journalOf({ conversation, runId });
    return this.journals.phasesOf(lines, { stepRunning });
  }

  private async conversationOf(
    sessionId: string,
  ): Promise<ConversationPlace | null> {
    const session = await this.sessions.getById(sessionId);
    return session === null
      ? null
      : placeOf(session.conversationId, session.conversationFile);
  }
}

function placeOf(
  conversationId: string | null,
  file: string | null,
): ConversationPlace | null {
  return conversationId === null || file === null
    ? null
    : { conversationId, file };
}
