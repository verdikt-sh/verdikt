import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowServerApprovalService } from "@repo/core/modules/flow/services/flow-server-approval/flow-server-approval.service";
import {
  FlowStartCheckService,
  type StartCheck,
  type StartQuestion,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import type { McpServer } from "@repo/core/modules/mcp-server/mcp-server.service";
import {
  type RepoPlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface StepServers {
  servers: readonly McpServer[];
  place: RepoPlace;
}

@Injectable()
export class FlowStepTrustService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly worktrees: WorktreeService,
    private readonly serverApprovals: FlowServerApprovalService,
    private readonly startCheck: FlowStartCheckService,
  ) {}

  public async prepare(sessionId: string): Promise<StartCheck> {
    const { flow, scripts, unread } = await this.askedBy(sessionId);
    this.startCheck.refuseUnread(unread);
    return {
      flow,
      refused: null,
      refusedOutside: false,
      missing: [],
      missingAgents: [],
      questions: await this.startCheck.questionsOf(scripts),
      secrets: [],
      signIns: [],
      tools: null,
      flowTrusts: [],
    };
  }

  public async trust(
    sessionId: string,
    questions: readonly StartQuestion[],
  ): Promise<number> {
    const { scripts } = await this.askedBy(sessionId);
    return this.startCheck.approve(scripts, questions);
  }

  public async untrustedOf({ servers, place }: StepServers): Promise<string[]> {
    const { scripts, unread } = await this.serverApprovals.inStep({
      servers,
      repoId: place.repoId,
      worktree: place.path,
    });
    const questions = await this.startCheck.questionsOf(scripts);
    return [
      ...questions.map(({ script }) => script),
      ...unread.map(({ path }) => path),
    ];
  }

  private async askedBy(sessionId: string) {
    const run = await this.runs.bySessionId(sessionId);
    const step = run?.runs().stepOf(sessionId) ?? null;
    const snapshot =
      run === null || step === null ? null : run.path().snapshotStep(step.seq);
    const place =
      run === null ? null : await this.worktrees.repoPlaceOf(run.taskId);
    if (run === null || place === null || snapshot?.kind !== "skill") {
      throw new ArgumentInvalidException(
        "no step of a flow with a worktree ready runs in this session",
        { metadata: { sessionId } },
      );
    }
    return {
      flow: run.snapshot.name,
      ...(await this.serverApprovals.inStep({
        servers: snapshot.mcp,
        repoId: place.repoId,
        worktree: place.path,
      })),
    };
  }
}
