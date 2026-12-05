import { Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import {
  SessionService,
  type SessionView,
} from "@repo/core/modules/session/session.service";
import { AddSessionCommand } from "@repo/core/modules/task/commands/add-session/add-session.command";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@CommandHandler(AddSessionCommand)
@Injectable()
export class AddSessionCommandHandler implements ICommandHandler<AddSessionCommand> {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly flows: FlowService,
    private readonly sessions: SessionService,
    private readonly events: EventBus,
  ) {}

  public async execute({ props }: AddSessionCommand): Promise<SessionView> {
    const place = await this.worktrees.placeOf(props.taskId);
    const launch =
      place === null
        ? null
        : await this.flows.expand({
            repoId: place.repoId,
            prompt: props.prompt,
            choices: props,
          });
    const session =
      launch === null
        ? await this.sessions.create(props)
        : await this.flows.createSession(props, launch);
    this.events.publish(new SessionTurnedOnEvent(props.taskId));
    return session;
  }
}
