import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunChangedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-changed.event";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  FlowScriptsNotTrustedException,
  FlowSecretsUnavailableException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  OVER_RUN_STATUSES,
  type RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import { FlowStepTrustService } from "@repo/core/modules/flow/services/flow-step-trust/flow-step-trust.service";
import { FlowWorkflowStepService } from "@repo/core/modules/flow/services/flow-workflow-step/flow-workflow-step.service";
import { RunSkillsService } from "@repo/core/modules/flow/services/run-skills/run-skills.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type McpServer,
  McpServerService,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ScriptWorktreeNotReadyException } from "@repo/core/modules/script/domain/script-run/script-run.exceptions";
import { SessionOffException } from "@repo/core/modules/session/domain/session/session.exceptions";
import {
  SessionService,
  type SessionToolGrant,
} from "@repo/core/modules/session/session.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const OVER: ReadonlySet<RunStatus> = new Set(OVER_RUN_STATUSES);

const ENDED: ReadonlySet<RunStatus> = new Set([...OVER, "interrupted"]);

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
    private readonly failures: FlowStepFailureService,
    private readonly runSkills: RunSkillsService,
    private readonly overrides: ItemOverrideDomainService,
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
    let runId: string | null = null;
    try {
      const run = await this.runs.bySessionId(sessionId);
      runId = run?.id ?? null;
      const status = run?.runs().stepOf(sessionId)?.status ?? null;
      if (status === null || ENDED.has(status)) {
        await this.mcp.revoke(sessionId);
      }
    } catch (error) {
      this.logging.error(
        "the tools of a step that ended could not be taken back",
        { context: "flow-step-tools", runId, sessionId, err: error },
      );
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
      const script = await this.workflowSteps.scriptOf({ run, seq: step.seq });
      return script === null
        ? null
        : { config: null, env: {}, workflowScript: script, skills: null };
    }
    if (snapshot?.kind !== "skill") {
      return null;
    }
    const servers =
      snapshot.mcp.length === 0
        ? null
        : await this.grantedTo({ run, sessionId, servers: snapshot.mcp });
    const skills = await this.runSkills.pluginOf(
      run,
      this.overrides.applied(snapshot, step.item?.value ?? null).skill,
    );
    return servers === null && skills === null
      ? null
      : { config: null, env: {}, workflowScript: null, ...servers, skills };
  }

  private async grantedTo({
    run,
    sessionId,
    servers,
  }: {
    run: FlowRunAggregate;
    sessionId: string;
    servers: readonly McpServer[];
  }): Promise<Pick<SessionToolGrant, "config" | "env"> | null> {
    const place = await this.worktrees.repoPlaceOf(run.taskId);
    if (place === null) {
      throw new ScriptWorktreeNotReadyException(
        "a step's MCP servers wait for its worktree",
        { metadata: { runId: run.id, sessionId } },
      );
    }
    const past = run.isPast(sessionId);
    const untrusted = past
      ? []
      : await this.trust.untrustedOf({ servers, place });
    if (untrusted.length > 0) {
      throw new FlowScriptsNotTrustedException(
        "what an MCP server of the step runs is not the version approved",
        { metadata: { scripts: untrusted } },
      );
    }
    const { root } = await this.repos.get(place.repoId);
    const grant = await this.mcp.grant({
      id: sessionId,
      runId: run.id,
      taskId: run.taskId,
      servers,
      flow: run.snapshot.name,
      cwd: place.path,
      checkout: root,
    });
    if (grant.kind === "none") {
      return null;
    }
    if (grant.kind === "failed") {
      const { reason, err } = grant;
      if (past) {
        this.logging.warn("a step that ended opens without its MCP servers", {
          context: "flow-step-tools",
          runId: run.id,
          sessionId,
          reason,
          err,
        });
        return null;
      }
      await this.failures.failedIn({ sessionId, reason, err });
      throw err instanceof Error
        ? err
        : new FlowSecretsUnavailableException(
            "an MCP server of the step has no secret",
            { metadata: { runId: run.id, sessionId } },
          );
    }
    if (grant.kind === "closed" || (!past && (await this.isOver(sessionId)))) {
      await this.mcp.revoke(sessionId);
      throw new SessionOffException(
        "the step ended while its MCP servers started",
        { metadata: { runId: run.id, sessionId } },
      );
    }
    return { config: grant.config, env: grant.env };
  }

  private async isOver(sessionId: string): Promise<boolean> {
    const run = await this.runs.bySessionId(sessionId);
    const status = run?.runs().stepOf(sessionId)?.status ?? null;
    return status === null || OVER.has(status);
  }
}
