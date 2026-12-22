import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { GetWorkflowPhasesQuery } from "@repo/core/modules/flow/queries/get-workflow-phases/get-workflow-phases.query";
import type { WorkflowPhaseResponseDto } from "@repo/core/modules/flow/queries/get-workflow-phases/get-workflow-phases.response.dto";
import { SessionService } from "@repo/core/modules/session/session.service";

@QueryHandler(GetWorkflowPhasesQuery)
@Injectable()
export class GetWorkflowPhasesQueryHandler implements IQueryHandler<GetWorkflowPhasesQuery> {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
  ) {}

  public async execute({
    props: { runId, seq },
  }: GetWorkflowPhasesQuery): Promise<WorkflowPhaseResponseDto[]> {
    const step = (await this.runs.getById(runId))?.stepAt(seq) ?? null;
    const sessionId = step?.sessionId ?? null;
    const workflowRunId = step?.workflowRunId ?? null;
    if (step === null || sessionId === null || workflowRunId === null) {
      return [];
    }
    return this.sessions.workflowPhasesOf({
      sessionId,
      runId: workflowRunId,
      stepRunning: step.isIn("running"),
    });
  }
}
