import { Inject, Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import {
  FlowService,
  type FlowStepOf,
} from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { SessionSkillCalledEvent } from "@repo/core/modules/session/domain/session/session-skill-called.event";
import { SessionStepStartedEvent } from "@repo/core/modules/session/domain/session/session-step-started.event";
import {
  SKILL_USE_FILE_PORT,
  type SkillUseFilePort,
} from "@repo/core/modules/skill-use/adapters/skill-use-file/skill-use-file.port";
import { SkillUseLineDomainService } from "@repo/core/modules/skill-use/domain/services/skill-use-line/skill-use-line.domain-service";
import { SkillUseRecordedEvent } from "@repo/core/modules/skill-use/domain/skill-use/skill-use-recorded.event";
import type { SkillUse } from "@repo/core/modules/skill-use/domain/skill-use/skill-use.types";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

type Called = SessionSkillCalledEvent["props"];

type StepStarted = SessionStepStartedEvent["props"];

type Started = FlowStepStartedEvent["props"];

interface RepoOf {
  id: string;
  name: string;
}

type Heard =
  | SessionSkillCalledEvent
  | SessionStepStartedEvent
  | FlowStepStartedEvent;

type Call = Called & { step: FlowStepOf | null };

@EventsHandler(
  SessionSkillCalledEvent,
  SessionStepStartedEvent,
  FlowStepStartedEvent,
)
@Injectable()
export class SkillUseService implements IEventHandler<Heard> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(SKILL_USE_FILE_PORT) private readonly file: SkillUseFilePort,
    private readonly lines: SkillUseLineDomainService,
    private readonly preferences: PreferenceService,
    private readonly tasks: TaskService,
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly skills: SkillService,
    private readonly flows: FlowService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "skill-use" });
  }

  public handle(event: Heard): void {
    if (event instanceof FlowStepStartedEvent) {
      this.recordFlowStepStart(event.props).catch((error: unknown) => {
        this.logger.error("a flow step start could not be written", {
          runId: event.props.runId,
          step: event.props.step,
          err: error,
        });
      });
      return;
    }
    const recorded =
      event instanceof SessionStepStartedEvent
        ? this.recordStep(event.props)
        : this.recordCall(event.props);
    recorded.catch((error: unknown) => {
      this.logger.error("a skill use could not be written", {
        sessionId: event.props.sessionId,
        err: error,
      });
    });
  }

  private async recordStep(started: StepStarted): Promise<void> {
    const step = await this.flows.stepOf(started.sessionId, started.stepIndex);
    if (step?.callsSkill === true) {
      await this.record({
        ...started,
        skill: step.skill,
        level: null,
        caller: "flow",
        step,
      });
    }
  }

  private async recordCall(called: Called): Promise<void> {
    const step =
      called.stepIndex === null
        ? null
        : await this.flows.stepOf(called.sessionId, called.stepIndex);
    if (called.caller !== "flow") {
      await this.record({ ...called, step });
    } else if (step?.callsSkill !== true || step.skill !== called.skill) {
      await this.record({ ...called, caller: "person", step });
    }
  }

  private async record({ step, ...called }: Call): Promise<void> {
    const [ownership, repo] = await Promise.all([
      this.tasks.ownershipOf(called.taskId),
      this.repoOf(called.taskId),
    ]);
    const identity =
      ownership ?? (await this.preferences.writeIdentity(called.at, null));
    const level =
      called.level ??
      (await this.skills.levelOf(repo?.id ?? null, called.skill));
    const use: SkillUse = {
      id: uuidV7(called.at),
      at: called.at,
      member: identity.owner,
      org: identity.orgId,
      skill: called.skill,
      level,
      caller: called.caller,
      flow: step?.flow ?? null,
      flowLevel: step?.level ?? null,
      flowRun: step?.run ?? null,
      flowStep: step?.step ?? null,
      flowSteps: step?.steps ?? null,
      repo: repo?.name ?? null,
      task: called.taskId,
      session: called.sessionId,
      conversation: called.conversationId,
      model: called.model,
      effort: called.effort,
    };
    await this.file.append(this.lines.lineOf(use));
    this.events.publish(new SkillUseRecordedEvent());
  }

  private async recordFlowStepStart(started: Started): Promise<void> {
    const [ownership, repo] = await Promise.all([
      this.tasks.ownershipOf(started.taskId),
      this.repoOf(started.taskId),
    ]);
    const identity =
      ownership ?? (await this.preferences.writeIdentity(started.at, null));
    await this.file.append(
      this.lines.flowStepStartLineOf({
        id: uuidV7(started.at),
        at: started.at,
        member: identity.owner,
        org: identity.orgId,
        flow: started.flow,
        flowLevel: started.level,
        run: started.runId,
        task: started.taskId,
        step: started.step,
        steps: started.steps,
        repo: repo?.name ?? null,
      }),
    );
    this.events.publish(new SkillUseRecordedEvent());
  }

  private async repoOf(taskId: string): Promise<RepoOf | null> {
    const place = await this.worktrees.repoPlaceOf(taskId);
    if (place === null) {
      return null;
    }
    const repo = await this.repos.get(place.repoId);
    return { id: repo.id, name: repo.name };
  }
}
