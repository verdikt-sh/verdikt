import { Injectable } from "@nestjs/common";
import type { ConversationsView } from "@repo/core/modules/flow/flow.service";
import type { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import type { TaskResponseDto } from "@repo/core/modules/task/mappers/task.response.dto";
import type { ListArchivedResponseDto } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import type { ListTasksResponseDto } from "@repo/core/modules/task/queries/list-tasks/list-tasks.response.dto";

function listed<Conversation extends { taskId: string }>(
  conversations: readonly Conversation[],
  taskOf: ReadonlyMap<string, TaskResponseDto>,
): (Omit<Conversation, "taskId"> & { task: TaskResponseDto })[] {
  return conversations.flatMap(({ taskId, ...conversation }) => {
    const task = taskOf.get(taskId);
    return task === undefined ? [] : [{ ...conversation, task }];
  });
}

interface ArchivedTasks {
  readonly archived: readonly TaskAggregate[];
  readonly spaceOf: (task: TaskAggregate) => string | null;
}

@Injectable()
export class ConversationListService {
  public listed(
    { flows, tools }: ConversationsView,
    tasks: readonly TaskResponseDto[],
  ): Pick<ListTasksResponseDto, "flowConversations" | "toolConversations"> {
    const taskOf = new Map(tasks.map((task) => [task.id, task]));
    return {
      flowConversations: listed(flows, taskOf),
      toolConversations: listed(tools, taskOf),
    };
  }

  public archived(
    { flows, tools }: ConversationsView,
    { archived, spaceOf }: ArchivedTasks,
  ): Pick<ListArchivedResponseDto, "flowConversations" | "toolConversations"> {
    const flowOf = new Map(flows.map((flow) => [flow.taskId, flow]));
    const toolOf = new Map(tools.map((tool) => [tool.taskId, tool]));
    const places = archived.flatMap((task) =>
      task.archivedAt === null
        ? []
        : [
            {
              id: task.id,
              place: task.repoName,
              archivedAt: task.archivedAt,
              orgId: spaceOf(task),
            },
          ],
    );
    return {
      flowConversations: places.flatMap((place) => {
        const flow = flowOf.get(place.id);
        return flow === undefined
          ? []
          : [
              {
                ...place,
                flowId: flow.flowId,
                flowName: flow.flowName,
                request: flow.request,
              },
            ];
      }),
      toolConversations: places.flatMap((place) => {
        const tool = toolOf.get(place.id);
        return tool === undefined
          ? []
          : [
              {
                ...place,
                repoId: tool.repoId,
                toolName: tool.toolName,
                request: tool.request,
              },
            ];
      }),
    };
  }
}
