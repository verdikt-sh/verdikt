import { Inject, Injectable } from "@nestjs/common";
import {
  LABEL_SET_REPOSITORY,
  type LabelSetRepositoryPort,
} from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import {
  LABEL_DB,
  type LabelDb,
} from "@repo/core/modules/label/database/label.tables";
import type {
  LabelledTask,
  UsedLabel,
  WrittenLabel,
} from "@repo/core/modules/label/domain/label-set/label-set.types";
import { UsedLabelsDomainService } from "@repo/core/modules/label/domain/services/used-labels/used-labels.domain-service";
import { LabelAccessService } from "@repo/core/modules/label/services/label-access/label-access.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import type { Label, LabelOrigin } from "@repo/sdk/label";

export interface TaskLabelView extends Label {
  origin: LabelOrigin;
  by: string | null;
}

export interface LabelledTaskView {
  taskId: string;
  editable: boolean;
  labels: TaskLabelView[];
}

interface SpacePeople {
  me: string;
  names: ReadonlyMap<string, string>;
}

function viewOf(
  label: WrittenLabel,
  { me, names }: SpacePeople,
): TaskLabelView {
  const { key, value, origin, originName, setBy } = label;
  const other = setBy === me ? null : (names.get(setBy) ?? null);
  return { key, value, origin, by: origin === "hand" ? other : originName };
}

@Injectable()
export class LabelReadService {
  public constructor(
    @Inject(LABEL_SET_REPOSITORY)
    private readonly sets: LabelSetRepositoryPort,
    @Inject(LABEL_DB) private readonly db: LabelDb,
    private readonly access: LabelAccessService,
    private readonly used: UsedLabelsDomainService,
    private readonly tasks: TaskService,
    private readonly team: TeamService,
  ) {}

  public async tasksIn(orgId: string | null): Promise<LabelledTaskView[]> {
    const { me, attached, edits } = await this.access.rightsIn(orgId);
    const tasks = await this.ownersIn(orgId, attached);
    const [sets, names] = await Promise.all([
      this.sets.findByIds([...tasks.keys()]),
      orgId === null ? new Map() : this.access.memberNames(orgId),
    ]);
    const labels = new Map(sets.map((set) => [set.taskId, set.labels]));
    return [...tasks].map(([taskId, task]) => ({
      taskId,
      editable: edits(task),
      labels: (labels.get(taskId) ?? []).map((label) =>
        viewOf(label, { me, names }),
      ),
    }));
  }

  public async usedIn(orgId: string | null): Promise<UsedLabel[]> {
    const { attached } = await this.access.rightsIn(orgId);
    const spellings = await this.db
      .selectFrom("task_label")
      .select(({ fn }) => [
        "key",
        "value",
        fn.countAll<number | string>().as("tasks"),
      ])
      .$if(orgId !== null, (query) => query.where("org_id", "=", orgId ?? ""))
      .$if(orgId === null && attached.size > 0, (query) =>
        query.where("org_id", "not in", [...attached]),
      )
      .groupBy(["key", "value"])
      .execute();
    return this.used.ranked(
      spellings.map(({ key, value, tasks }) => ({
        label: { key, value },
        tasks: Number(tasks),
      })),
    );
  }

  private async ownersIn(
    orgId: string | null,
    attached: ReadonlySet<string>,
  ): Promise<Map<string, LabelledTask>> {
    const [mine, theirs] = await Promise.all([
      this.tasks.factsOf(null),
      orgId === null ? null : this.team.factsIn(orgId),
    ]);
    return new Map([
      ...[...(theirs ?? [])].map(
        ([taskId, task]) => [taskId, { ...task, mine: false }] as const,
      ),
      ...[...mine].filter(([, task]) =>
        orgId === null ? !attached.has(task.orgId) : task.orgId === orgId,
      ),
    ]);
  }
}
