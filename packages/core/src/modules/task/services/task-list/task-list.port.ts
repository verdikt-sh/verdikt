import type { SpaceRead } from "@repo/core/libs/space/space-read";
import type { MemberTaskState } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import type {
  TaskAggregate,
  TaskArchive,
  TaskRetitling,
} from "@repo/core/modules/task/domain/task/task.aggregate";
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";
import type { ListArchivedResponseDto } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import type { ListTasksResponseDto } from "@repo/core/modules/task/queries/list-tasks/list-tasks.response.dto";
import type { PickUpInput } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.types";

export const TASK_LIST = Symbol("TASK_LIST");

export interface TaskMove {
  taskId: string;
  beforeTaskId: string | null;
}

export interface TaskRename {
  taskId: string;
  title: string;
}

export interface TaskTurn {
  taskId: string;
  state: TaskState;
}

export interface ArchivedRunSource {
  runsAmong(taskIds: readonly string[]): Promise<ReadonlySet<string>>;
}

export interface TaskListPort {
  list(): Promise<ListTasksResponseDto>;
  archived(read: SpaceRead): Promise<ListArchivedResponseDto>;
  listRunsApartWith(source: ArchivedRunSource): void;
  move(move: TaskMove): Promise<void>;
  rename(rename: TaskRename): Promise<void>;
  retitle(taskId: string, retitling: TaskRetitling): Promise<void>;
  turn(turn: TaskTurn): Promise<boolean>;
  turnOffLeftOn(taskIds: readonly string[]): Promise<void>;
  finishTurnOff(taskId: string): Promise<void>;
  turnOnUnfinished(): Promise<void>;
  pickUp(input: PickUpInput): Promise<TaskResponseDto>;
  putDown(taskId: string): Promise<boolean>;
  followMemberTask(taskId: string, state: MemberTaskState): Promise<void>;
  followMemberFolder(taskId: string, taskFolder: string): Promise<void>;
  followMemberTitle(taskId: string, title: string): Promise<void>;
  forgetPickedUp(orgId: string): Promise<void>;
  keepBranch(taskId: string, branch: string): Promise<TaskAggregate | null>;
  pin(taskId: string): Promise<void>;
  unpin(taskId: string): Promise<void>;
  archive(taskId: string, archive: TaskArchive): Promise<boolean>;
  isArchived(taskId: string): Promise<boolean>;
  restore(taskId: string): Promise<TaskResponseDto>;
  applyRemote(tasks: readonly TaskAggregate[]): Promise<void>;
}
