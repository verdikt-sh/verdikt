import { Inject, Injectable } from "@nestjs/common";
import {
  LABEL_NAMES_REPOSITORY,
  type LabelNamesRepositoryPort,
} from "@repo/core/modules/label/database/label-names/label-names.repository.port";
import {
  LABEL_SET_REPOSITORY,
  type LabelSetRepositoryPort,
} from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import type { RenamedLabel } from "@repo/core/modules/label/domain/label-names/label-names.types";
import type { LabelSetAggregate } from "@repo/core/modules/label/domain/label-set/label-set.aggregate";
import type {
  FoundLabel,
  UsedLabel,
  WrittenLabel,
} from "@repo/core/modules/label/domain/label-set/label-set.types";
import { UsedLabelsDomainService } from "@repo/core/modules/label/domain/services/used-labels/used-labels.domain-service";
import { LabelAccessService } from "@repo/core/modules/label/services/label-access/label-access.service";
import { LabelFoundService } from "@repo/core/modules/label/services/label-found/label-found.service";
import { LabelTaskService } from "@repo/core/modules/label/services/label-task/label-task.service";
import {
  type Label,
  labelIdentity,
  type LabelOrigin,
  sameLabel,
} from "@repo/sdk/label";

export interface TaskLabelView extends Label {
  origin: LabelOrigin;
  by: string | null;
}

export interface LabelledTaskView {
  taskId: string;
  editable: boolean;
  nameable: boolean;
  labels: TaskLabelView[];
  found: FoundLabel[];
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
    @Inject(LABEL_NAMES_REPOSITORY)
    private readonly names: LabelNamesRepositoryPort,
    private readonly found: LabelFoundService,
    private readonly access: LabelAccessService,
    private readonly used: UsedLabelsDomainService,
    private readonly tasks: LabelTaskService,
  ) {}

  public async tasksIn(orgId: string | null): Promise<LabelledTaskView[]> {
    const { me, attached, edits, renames } = await this.access.rightsIn(orgId);
    const tasks = await this.tasks.tasksIn({ orgId, attached });
    const [sets, found, names] = await Promise.all([
      this.sets.findByIds([...tasks.keys()]),
      this.found.all(),
      orgId === null ? new Map() : this.access.memberNames(orgId),
    ]);
    const named = LabelNamesAggregate.lookup(
      await this.names.findByIds(sets.map(({ orgId: spaceId }) => spaceId)),
    );
    const labels = new Map(
      sets.map((set) => [set.taskId, named(set.orgId).shown(set.labels)]),
    );
    return [...tasks].map(([taskId, task]) => ({
      taskId,
      editable: edits(task),
      nameable: renames(task.orgId),
      labels: (labels.get(taskId) ?? []).map((label) =>
        viewOf(label, { me, names }),
      ),
      found: edits(task)
        ? (found.get(taskId) ?? []).flatMap((one) => {
            const label = named(task.orgId).shownFor(one);
            const kept = labels
              .get(taskId)
              ?.find(({ key }) => key === label.key);
            return kept === undefined || sameLabel(kept, label)
              ? []
              : [{ ...label, by: one.by }];
          })
        : [],
    }));
  }

  public async usedIn(orgId: string | null): Promise<UsedLabel[]> {
    const sets =
      orgId === null
        ? await this.setsInPersonal()
        : await this.sets.findByOrganisation(orgId);
    return this.used.ranked([...(await this.shownIn(sets)).values()].flat());
  }

  public async shownOn(
    taskIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly Label[]>> {
    const shown = await this.shownIn(await this.sets.findByIds(taskIds));
    const spelled = new Map(
      this.used
        .ranked([...shown.values()].flat())
        .map(({ label }) => [labelIdentity(label), label]),
    );
    return new Map(
      [...shown].map(([taskId, labels]) => [
        taskId,
        labels.map(
          ({ key, value }) =>
            spelled.get(labelIdentity({ key, value })) ?? { key, value },
        ),
      ]),
    );
  }

  public async renamedIn(orgId: string | null): Promise<RenamedLabel[]> {
    const names = await this.names.getById(
      orgId ?? (await this.access.rightsIn(null)).orgId,
    );
    return names?.renamed ?? [];
  }

  private async setsInPersonal(): Promise<LabelSetAggregate[]> {
    const attached = await this.access.attached();
    const tasks = await this.tasks.tasksIn({ orgId: null, attached });
    return this.sets.findByIds([...tasks.keys()]);
  }

  private async shownIn(
    sets: readonly LabelSetAggregate[],
  ): Promise<ReadonlyMap<string, readonly WrittenLabel[]>> {
    const names = LabelNamesAggregate.lookup(
      await this.names.findByIds(sets.map(({ orgId }) => orgId)),
    );
    return new Map(
      sets.map(({ taskId, orgId, labels }) => [
        taskId,
        names(orgId).shown(labels),
      ]),
    );
  }
}
