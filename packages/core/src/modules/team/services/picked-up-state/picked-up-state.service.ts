import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  type MemberTaskState,
  type PickedUpTask,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { TeamService } from "@repo/core/modules/team/team.service";

@EventsHandler(ServerStateChangedEvent)
@Injectable()
export class PickedUpStateService implements IEventHandler<ServerStateChangedEvent> {
  readonly #queue = new KeyedQueue();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly tasks: TaskService,
    private readonly board: BoardService,
    private readonly team: TeamService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "team" });
    board.follow((taskIds, origin) => {
      if (origin !== "copies") {
        void this.follow(taskIds);
      }
    });
  }

  public handle(event: ServerStateChangedEvent): void {
    if (event.connected) {
      void this.follow(null);
    }
  }

  public async follow(taskIds: readonly string[] | null): Promise<void> {
    try {
      const membership = await this.board.membership();
      if (membership === null) {
        return;
      }
      const touched = taskIds === null ? null : new Set(taskIds);
      const pickedUp = (await this.tasks.pickedUp()).filter(
        ({ taskId, orgId }) =>
          orgId === membership.organisationId &&
          (touched === null || touched.has(taskId)),
      );
      await Promise.all(
        pickedUp.map((task) =>
          this.#queue
            .run(task.taskId, () => this.followed(task))
            .catch((error: unknown) => {
              this.logger.warn(
                "the state of a picked-up task could not be followed",
                { err: error, taskId: task.taskId },
              );
            }),
        ),
      );
    } catch (error) {
      this.logger.warn(
        "the state of the picked-up tasks could not be followed",
        {
          err: error,
        },
      );
    }
  }

  private async followed({ taskId, orgId }: PickedUpTask): Promise<void> {
    const state = await this.stateOf(taskId, orgId);
    if (state !== null) {
      await this.tasks.followMemberTask(taskId, state);
    }
  }

  private async stateOf(
    taskId: string,
    orgId: string,
  ): Promise<MemberTaskState | null> {
    const detail = await this.board.task(taskId);
    if (detail !== null) {
      return detail.task.archivedAt === null ? detail.task.state : "archived";
    }
    const { mirrored, outside } = await this.team.placed(orgId, [taskId]);
    if (mirrored.has(taskId)) {
      return null;
    }
    return outside.has(taskId) ? "archived" : "gone";
  }
}
