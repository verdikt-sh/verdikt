import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  LABEL_NAMES_REPOSITORY,
  type LabelNamesRepositoryPort,
} from "@repo/core/modules/label/database/label-names/label-names.repository.port";
import {
  LABEL_SET_REPOSITORY,
  type LabelSetRepositoryPort,
} from "@repo/core/modules/label/database/label-set/label-set.repository.port";
import { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import {
  LabelKeyTakenException,
  LabelNamesNotYoursException,
} from "@repo/core/modules/label/domain/label-names/label-names.exceptions";
import type {
  LabelName,
  LabelNameUndo,
} from "@repo/core/modules/label/domain/label-names/label-names.types";
import { LabelRefusedException } from "@repo/core/modules/label/domain/label-set/label-set.exceptions";
import type { WrittenLabel } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { UsedLabelsDomainService } from "@repo/core/modules/label/domain/services/used-labels/used-labels.domain-service";
import { LabelAccessService } from "@repo/core/modules/label/services/label-access/label-access.service";
import { LabelWatchService } from "@repo/core/modules/label/services/label-watch/label-watch.service";
import {
  type Label,
  LABEL_REFUSALS,
  readLabelParts,
  sameLabel,
} from "@repo/sdk/label";

export interface LabelRenaming {
  orgId: string | null;
  from: Label;
  to: Label;
}

export interface LabelNamed {
  tasks: number;
  undo: LabelNameUndo[];
}

export interface LabelRenamed extends LabelNamed {
  to: Label;
  merged: boolean;
}

interface Naming {
  names: LabelNamesAggregate;
  by: string;
  at: Date;
}

interface LabelsCarried {
  written: WrittenLabel[];
  used: Label[];
}

function tasksWith(used: readonly Label[], label: Label): number {
  return used.filter((one) => sameLabel(one, label)).length;
}

@Injectable()
export class LabelRenameService {
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(LABEL_NAMES_REPOSITORY)
    private readonly names: LabelNamesRepositoryPort,
    @Inject(LABEL_SET_REPOSITORY)
    private readonly sets: LabelSetRepositoryPort,
    private readonly access: LabelAccessService,
    private readonly used: UsedLabelsDomainService,
    private readonly watch: LabelWatchService,
    private readonly clock: ClockService,
  ) {}

  public async rename({
    orgId,
    from,
    to,
  }: LabelRenaming): Promise<LabelRenamed> {
    const asked = this.renamedTo(from, to);
    return this.named(orgId, async ({ names, ...naming }) => {
      const { used } = await this.carriedWith(names);
      const { target, undo } = names.rename({
        from,
        to: this.asWritten(asked, { from, names, used }),
        ...naming,
      });
      if (
        target.value === null &&
        used.some(({ key, value }) => key === target.key && value !== null)
      ) {
        throw new LabelKeyTakenException("this key already has values");
      }
      return {
        tasks: tasksWith(used, from),
        to: target,
        merged: !sameLabel(target, from) && tasksWith(used, target) > 0,
        undo,
      };
    });
  }

  public hide(orgId: string | null, label: Label): Promise<LabelNamed> {
    return this.named(orgId, async ({ names, ...naming }) => {
      const { written, used } = await this.carriedWith(names);
      return {
        tasks: tasksWith(used, label),
        undo: names.hide({ label, written, ...naming }),
      };
    });
  }

  public undo(
    orgId: string | null,
    changes: readonly LabelNameUndo[],
  ): Promise<void> {
    return this.named(orgId, ({ names, ...naming }) => {
      names.undo(changes, naming);
      return Promise.resolve();
    });
  }

  public async receive(
    orgId: string,
    received: readonly LabelName[],
  ): Promise<void> {
    if (received.length === 0) {
      return;
    }
    await this.turns.run(orgId, async () => {
      const names =
        (await this.names.getById(orgId)) ?? LabelNamesAggregate.empty(orgId);
      names.receive(received);
      if (names.changedNames.length > 0) {
        await this.names.saveReceived(names);
        this.watch.changed();
      }
    });
  }

  public leaveOrganisation(orgId: string): Promise<void> {
    return this.turns.run(orgId, async () => {
      const names = await this.names.getById(orgId);
      if (names !== null && (await this.names.delete(names))) {
        this.watch.changed();
      }
    });
  }

  private async named<T>(
    asked: string | null,
    change: (naming: Naming) => Promise<T>,
  ): Promise<T> {
    const { orgId } = await this.access.rightsIn(asked);
    return this.turns.run(orgId, async () => {
      const { me, renames } = await this.access.rightsIn(asked);
      if (!renames(orgId)) {
        throw new LabelNamesNotYoursException(
          "only an owner or an admin renames a label for everyone",
        );
      }
      const names =
        (await this.names.getById(orgId)) ?? LabelNamesAggregate.empty(orgId);
      const done = await change({ names, by: me, at: this.clock.now() });
      if (names.changedNames.length > 0) {
        await this.names.save(names);
        this.watch.changed();
      }
      return done;
    });
  }

  private async carriedWith(
    names: LabelNamesAggregate,
  ): Promise<LabelsCarried> {
    const sets = await this.sets.findByOrganisation(names.orgId);
    return {
      written: sets.flatMap(({ labels }) => [...labels]),
      used: sets.flatMap(({ labels }) => names.shown(labels)),
    };
  }

  private renamedTo(from: Label, to: Label): Label {
    const read = readLabelParts(to);
    if (read.kind === "refused") {
      throw new LabelRefusedException(LABEL_REFUSALS[read.reason], {
        metadata: { reason: read.reason },
      });
    }
    const { label } = read;
    const renamesOnePart =
      from.value === null
        ? label.value === null
        : label.value !== null && label.key === from.key;
    if (!renamesOnePart) {
      throw new LabelRefusedException(
        "a rename changes the value, or the name of a label without one",
      );
    }
    return label;
  }

  private asWritten(
    label: Label,
    {
      from,
      names,
      used,
    }: { from: Label; names: LabelNamesAggregate; used: readonly Label[] },
  ): Label {
    const now = names.shownFor(label);
    return sameLabel(now, from)
      ? label
      : (this.used.ranked(used).find((one) => sameLabel(one.label, now))
          ?.label ?? now);
  }
}
