import { Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import {
  type FlowStart,
  FlowService,
} from "@repo/core/modules/flow/flow.service";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { AddSessionCommand } from "@repo/core/modules/task/commands/add-session/add-session.command";
import { TaskLabelsAskedEvent } from "@repo/core/modules/task/domain/task/task-labels-asked.event";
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

  public async execute({ props }: AddSessionCommand): Promise<FlowStart> {
    const { repoId } = await this.worktrees.startOf(props.taskId);
    const launch =
      repoId === null
        ? null
        : await this.flows.expand({
            repoId,
            prompt: props.prompt,
            choices: props,
            stepsAgent: props.stepsAgent,
            inputs: props.inputs,
            from: props.from,
            startRef: null,
            taskId: props.taskId,
          });
    const started =
      launch === null
        ? { session: await this.sessions.create(props), flowStep: null }
        : await this.flows.createSession(props, {
            launch,
            withoutTools: props.withoutTools,
            askToolsOf: props.askToolsOf,
          });
    const flow = launch === null ? null : this.flows.startLabelsOf(launch);
    if (flow !== null) {
      this.events.publish(
        new TaskLabelsAskedEvent({ taskId: props.taskId, labels: [], flow }),
      );
    }
    this.events.publish(new SessionTurnedOnEvent(props.taskId));
    return started;
  }
}
