import { Inject, Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { SessionSkillCalledEvent } from "@repo/core/modules/session/domain/session/session-skill-called.event";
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

interface RepoOf {
  id: string;
  name: string;
}

@EventsHandler(SessionSkillCalledEvent)
@Injectable()
export class SkillUseService implements IEventHandler<SessionSkillCalledEvent> {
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

  public handle(event: SessionSkillCalledEvent): void {
    this.record(event.props).catch((error: unknown) => {
      this.logger.error("a skill use could not be written", {
        sessionId: event.props.sessionId,
        skill: event.props.skill,
        err: error,
      });
    });
  }

  private async record(called: Called): Promise<void> {
    const [ownership, repo, step] = await Promise.all([
      this.tasks.ownershipOf(called.taskId),
      this.repoOf(called.taskId),
      called.stepIndex === null
        ? null
        : this.flows.stepOf(called.sessionId, called.stepIndex),
    ]);
    const identity =
      ownership ?? (await this.preferences.writeIdentity(called.at, null));
    const level = await this.skills.levelOf(repo?.id ?? null, called.skill);
    const use: SkillUse = {
      id: uuidV7(called.at),
      at: called.at,
      member: identity.owner,
      org: identity.orgId,
      skill: called.skill,
      level,
      caller:
        called.caller === "flow" && step?.skill !== called.skill
          ? "person"
          : called.caller,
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

  private async repoOf(taskId: string): Promise<RepoOf | null> {
    const place = await this.worktrees.placeOf(taskId);
    if (place === null) {
      return null;
    }
    const repo = await this.repos.get(place.repoId);
    return { id: repo.id, name: repo.name };
  }
}
