import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-changed.event";
import { FlowScriptsNotTrustedException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  OVER_RUN_STATUSES,
  type RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowStepTrustService } from "@repo/core/modules/flow/services/flow-step-trust/flow-step-trust.service";
import { FlowWorkflowStepService } from "@repo/core/modules/flow/services/flow-workflow-step/flow-workflow-step.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { McpServerService } from "@repo/core/modules/mcp-server/mcp-server.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  SessionService,
  type SessionToolGrant,
} from "@repo/core/modules/session/session.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const ENDED: ReadonlySet<RunStatus> = new Set([
  ...OVER_RUN_STATUSES,
  "interrupted",
]);

@Injectable()
@EventsHandler(FlowRunChangedEvent)
export class FlowStepToolsService
  implements OnModuleInit, IEventHandler<FlowRunChangedEvent>
{
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly mcp: McpServerService,
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly workflowSteps: FlowWorkflowStepService,
    private readonly trust: FlowStepTrustService,
    private readonly logging: LoggingService,
  ) {}

  public onModuleInit(): void {
    this.sessions.toolsWith({
      open: (sessionId) => this.opened(sessionId),
      close: (sessionId) => this.mcp.revoke(sessionId),
    });
  }

  public async handle({ sessionId }: FlowRunChangedEvent): Promise<void> {
    if (!this.mcp.granted(sessionId)) {
      return;
    }
    const run = await this.runs.bySessionId(sessionId);
    const status = run?.runs().stepOf(sessionId)?.status ?? null;
    if (status === null || ENDED.has(status)) {
      await this.mcp.revoke(sessionId);
    }
  }

  private async opened(sessionId: string): Promise<SessionToolGrant | null> {
    const run = await this.runs.bySessionId(sessionId);
    const step = run?.runs().stepOf(sessionId) ?? null;
    if (run === null || step === null) {
      return null;
    }
    const snapshot = run.path().snapshotStep(step.seq);
    if (snapshot?.kind === "workflow") {
      const copy = await this.workflowSteps.copyOf({ run, seq: step.seq });
      return copy === null
        ? null
        : { config: null, env: {}, workflowScript: copy };
    }
    if (snapshot?.kind !== "skill" || snapshot.mcp.length === 0) {
      return null;
    }
    const place = await this.worktrees.placeOf(run.taskId);
    if (place === null) {
      this.logging.warn("a step's MCP servers wait for its worktree", {
        context: "flow-step-tools",
        sessionId,
      });
      return null;
    }
    const untrusted = run.isPast(sessionId)
      ? []
      : await this.trust.untrustedOf({ servers: snapshot.mcp, place });
    if (untrusted.length > 0) {
      throw new FlowScriptsNotTrustedException(
        "what an MCP server of the step runs is not the version approved",
        { metadata: { scripts: untrusted } },
      );
    }
    const { root } = await this.repos.get(place.repoId);
    const grant = await this.mcp.grant({
      id: sessionId,
      servers: snapshot.mcp,
      flow: run.snapshot.name,
      cwd: place.path,
      checkout: root,
    });
    return grant === null ? null : { ...grant, workflowScript: null };
  }
}
