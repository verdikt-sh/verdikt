import { Injectable } from "@nestjs/common";
import type { LabelledTask } from "@repo/core/modules/label/domain/label-set/label-set.types";
import {
  type TaskFacts,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";

export interface LabelSpace {
  orgId: string | null;
  attached: ReadonlySet<string>;
}

@Injectable()
export class LabelTaskService {
  public constructor(
    private readonly tasks: TaskService,
    private readonly team: TeamService,
  ) {}

  public async taskOf(taskId: string): Promise<LabelledTask | null> {
    const known = await this.tasks.factsOf([taskId]);
    if (known.size > 0) {
      return (await this.labelled(known)).get(taskId) ?? null;
    }
    const theirs = (await this.team.factsOf([taskId])).get(taskId);
    return theirs === undefined
      ? null
      : { ...theirs, mine: false, takenBack: false };
  }

  public async tasksIn({
    orgId,
    attached,
  }: LabelSpace): Promise<Map<string, LabelledTask>> {
    const [known, theirs] = await Promise.all([
      this.tasks.factsOf(null),
      orgId === null ? null : this.team.factsIn(orgId),
    ]);
    const here = new Map(
      [...known].filter(([, task]) =>
        orgId === null ? !attached.has(task.orgId) : task.orgId === orgId,
      ),
    );
    return new Map([
      ...[...(theirs ?? [])].map(
        ([taskId, task]) =>
          [taskId, { ...task, mine: false, takenBack: false }] as const,
      ),
      ...(await this.labelled(here)),
    ]);
  }

  private async labelled(
    tasks: ReadonlyMap<string, TaskFacts>,
  ): Promise<Map<string, LabelledTask>> {
    const takenBack = await this.takenBackAmong(tasks);
    return new Map(
      [...tasks].map(([taskId, task]) => [
        taskId,
        { ...task, takenBack: takenBack.has(taskId) },
      ]),
    );
  }

  private async takenBackAmong(
    tasks: ReadonlyMap<string, TaskFacts>,
  ): Promise<ReadonlySet<string>> {
    const pickedUp = Map.groupBy(
      [...tasks].filter(([, { mine }]) => !mine),
      ([, { orgId }]) => orgId,
    );
    const takenBack = await Promise.all(
      [...pickedUp].map(async ([orgId, held]) => {
        const taskIds = held.map(([taskId]) => taskId);
        const { mirrored, outside } = await this.team.placed(orgId, taskIds);
        return taskIds.filter((id) => !mirrored.has(id) && !outside.has(id));
      }),
    );
    return new Set(takenBack.flat());
  }
}
