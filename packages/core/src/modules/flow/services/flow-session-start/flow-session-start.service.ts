import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { FlowLaunch } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";
import { FlowRunCodeService } from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.service";
import { FlowRunKeyService } from "@repo/core/modules/flow/services/flow-run-key/flow-run-key.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowStartCheckService } from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import type {
  FlowStart,
  StartedLaunch,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import { FlowToolCheckService } from "@repo/core/modules/flow/services/flow-tool-check/flow-tool-check.service";
import { LaunchToolsService } from "@repo/core/modules/flow/services/launch-tools/launch-tools.service";
import { TaskScriptsService } from "@repo/core/modules/flow/services/task-scripts/task-scripts.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type NewSessionInput,
  SessionService,
  type SessionView,
} from "@repo/core/modules/session/session.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";

@Injectable()
export class FlowSessionStartService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    private readonly notice: FlowRunNoticeService,
    private readonly catalog: FlowCatalogService,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly startCheck: FlowStartCheckService,
    private readonly newFlows: FlowNewService,
    private readonly queue: FlowRunQueueService,
    private readonly keys: FlowRunKeyService,
    private readonly launchTools: LaunchToolsService,
    private readonly taskScripts: TaskScriptsService,
    private readonly skills: SkillService,
    private readonly code: FlowRunCodeService,
    private readonly toolChecks: FlowToolCheckService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async created(
    session: NewSessionInput,
    { launch: asked, withoutTools, askToolsOf }: StartedLaunch,
  ): Promise<FlowStart> {
    const launch = await this.startCheck.check({
      launch: asked,
      taskId: session.taskId,
      withoutTools,
      askToolsOf,
    });
    if ((await this.runs.bySessionId(session.id)) !== null) {
      throw new ArgumentInvalidException(
        "a flow run already has this session",
        {
          metadata: { sessionId: session.id },
        },
      );
    }
    await this.skills.keepVersions(launch.skills);
    return this.queue.startsIn(session.taskId, async () => {
      const run = await this.prepared(session, launch);
      return this.queue.queued(run.id, async () => {
        await this.launchTools.leaveOut(session.taskId, {
          tools: launch.trusts.offered,
          withoutTools,
        });
        await this.runs.save(run);
        return this.headStarted(run, { session, launch });
      });
    });
  }

  private async prepared(
    session: NewSessionInput,
    launch: FlowLaunch,
  ): Promise<FlowRunAggregate> {
    const at = this.clock.now();
    const key = await this.keys.next(session.taskId);
    const run = FlowRunAggregate.start({
      id: uuidV7(at),
      taskId: session.taskId,
      key,
      sessionId: session.id,
      ref: launch.ref,
      source: launch.source,
      snapshot: launch.flow,
      parent: null,
      at,
    });
    const refusal = this.scriptSteps.refusalAt(
      run,
      run.currentStep()?.seq ?? 0,
    );
    if (refusal !== null) {
      throw new ArgumentInvalidException(refusal);
    }
    await this.code.joins(session.taskId, key);
    await this.taskScripts.bring(session.taskId, launch.flow);
    await this.toolChecks.beforeSave(run);
    return run;
  }

  private async headStarted(
    run: FlowRunAggregate,
    { session, launch }: { session: NewSessionInput; launch: FlowLaunch },
  ): Promise<FlowStart> {
    const at = run.startedAt;
    await this.newFlows.forget(this.catalog.idOf(launch.ref));
    const head = run.currentStep();
    if (head === null || head.sessionId !== session.id) {
      return { session: null, flowStep: this.scriptSteps.startedHead(run, at) };
    }
    let created: SessionView;
    try {
      const first = await this.scriptSteps.startAt(run, head.seq);
      if (first === null) {
        throw new ArgumentInvalidException(
          "the workflow of the first step is not approved",
          { metadata: { sessionId: session.id } },
        );
      }
      created = await this.sessions.create(
        {
          ...session,
          prompt: launch.title,
          taskTitled: session.taskTitled === true || launch.taskTitle !== null,
          permissionMode: launch.permissionMode,
        },
        first,
      );
    } catch (error) {
      await this.runs.delete(run).catch((removal: unknown) => {
        this.logger.error("the run of a session not created stays recorded", {
          sessionId: session.id,
          err: removal,
        });
      });
      throw error;
    }
    this.notice.changed(session.id);
    this.notice.stepStarted(run, { step: head.seq, at });
    return { session: created, flowStep: null };
  }
}
