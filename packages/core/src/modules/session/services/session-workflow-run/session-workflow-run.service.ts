import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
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
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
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
export class SessionWorkflowRunService implements OnApplicationBootstrap {
  private readonly copies = new KeyedQueue();
  private readonly readers = new Map<string, string>();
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

  public async onApplicationBootstrap(): Promise<void> {
    try {
      await this.runs.discardLeftovers();
    } catch (error) {
      this.logger.warn("the workflow copies left could not be removed", {
        err: error,
      });
    }
  }

  public scriptPathOf(stepRunId: string): string {
    return this.runs.scriptPathOf(stepRunId);
  }

  public scriptOpened(
    sessionId: string,
    script: PlacedWorkflowScript,
  ): Promise<string> {
    const { stepRunId } = script;
    this.readers.set(stepRunId, sessionId);
    return this.copies.run(stepRunId, () => this.runs.placeScript(script));
  }

  public async scriptClosed(sessionId: string): Promise<void> {
    const read = [...this.readers].flatMap(([stepRunId, reader]) =>
      reader === sessionId ? [stepRunId] : [],
    );
    for (const stepRunId of read) {
      this.readers.delete(stepRunId);
    }
    await Promise.all(
      read.map((stepRunId) => this.removed(stepRunId, sessionId)),
    );
  }

  private async removed(stepRunId: string, sessionId: string): Promise<void> {
    try {
      await this.copies.run(stepRunId, async () => {
        if (!this.readers.has(stepRunId)) {
          await this.runs.removeScript(stepRunId);
        }
      });
    } catch (error) {
      this.logger.warn("the workflow copy of a session could not be removed", {
        sessionId,
        stepRunId,
        err: error,
      });
    }
  }

  public async heard({ sessionId, facts }: WorkflowCallHeard): Promise<void> {
    const conversation = placeOf(facts.conversationId, facts.conversationFile);
    try {
      const session =
        facts.workflowRunId === null
          ? await this.sessions.getById(sessionId)
          : null;
      const runId =
        facts.workflowRunId ??
        (session === null ||
        conversation === null ||
        facts.workflowScriptPath === null
          ? null
          : await this.runs.latestRunOf({
              conversation,
              scriptPath: facts.workflowScriptPath,
              since: startOf(session),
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
    const session = await this.sessions.getById(sessionId);
    const conversation = conversationOf(session);
    if (session === null || conversation === null) {
      return {
        kind: "unreadable",
        reason: "the step's session has no conversation",
      };
    }
    const since = startOf(session);
    const found =
      runId ??
      (await this.runs.latestRunOf({
        conversation,
        scriptPath: this.runs.scriptPathOf(stepRunId),
        since,
      }));
    return found === null
      ? { kind: "unreadable", reason: "no workflow run of the step was found" }
      : this.runs.endOf({ conversation, runId: found, since });
  }

  public async phasesOf({
    sessionId,
    runId,
    stepRunning,
  }: WorkflowPhasesOf): Promise<WorkflowPhase[]> {
    const conversation = conversationOf(await this.sessions.getById(sessionId));
    if (conversation === null) {
      return [];
    }
    const lines = await this.runs.journalOf({ conversation, runId });
    return this.journals.phasesOf(lines, { stepRunning });
  }
}

function conversationOf(
  session: SessionAggregate | null,
): ConversationPlace | null {
  return session === null
    ? null
    : placeOf(session.conversationId, session.conversationFile);
}

function startOf(session: SessionAggregate): Date {
  return session.firstStartedAt ?? session.createdAt;
}

function placeOf(
  conversationId: string | null,
  file: string | null,
): ConversationPlace | null {
  return conversationId === null || file === null
    ? null
    : { conversationId, file };
}
