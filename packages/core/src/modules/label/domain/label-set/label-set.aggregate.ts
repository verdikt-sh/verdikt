import { Entity } from "@repo/core/libs/ddd/entity.base";
import { LabelRefusedException } from "@repo/core/modules/label/domain/label-set/label-set.exceptions";
import type {
  LabelChange,
  LabelWriter,
  WrittenLabel,
} from "@repo/core/modules/label/domain/label-set/label-set.types";
import { type Label, LABEL_REFUSALS, readLabelParts } from "@repo/sdk/label";

export interface LabelSetProps {
  orgId: string;
  labels: readonly WrittenLabel[];
  removedKeys: readonly string[];
}

export interface EmptyLabelSetInput {
  taskId: string;
  orgId: string;
  at: Date;
}

export interface LabelChangeByHand extends LabelChange {
  by: string;
  at: Date;
}

function readOrRefuse(label: Label): Label {
  const read = readLabelParts(label);
  if (read.kind === "refused") {
    throw new LabelRefusedException(LABEL_REFUSALS[read.reason], {
      metadata: { reason: read.reason },
    });
  }
  return read.label;
}

export class LabelSetAggregate extends Entity<LabelSetProps> {
  public static empty({
    taskId,
    orgId,
    at,
  }: EmptyLabelSetInput): LabelSetAggregate {
    return new LabelSetAggregate({
      id: taskId,
      props: { orgId, labels: [], removedKeys: [] },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get taskId(): string {
    return this.id;
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get labels(): readonly WrittenLabel[] {
    return this.props.labels;
  }

  public get removedKeys(): readonly string[] {
    return this.props.removedKeys;
  }

  public changeByHand({ set, remove, by, at }: LabelChangeByHand): boolean {
    const placed = new Map(
      set.map(readOrRefuse).map((label) => [label.key, label]),
    );
    const known = new Map(this.labels.map((label) => [label.key, label]));
    const removed = remove.filter((key) => known.has(key) && !placed.has(key));
    const written = [...placed.values()].filter(({ key, value }) => {
      const label = known.get(key);
      return label?.value !== value || label.origin !== "hand";
    });
    if (removed.length === 0 && written.length === 0) {
      return false;
    }
    for (const key of removed) {
      known.delete(key);
    }
    for (const label of written) {
      known.set(label.key, {
        ...label,
        origin: "hand",
        originName: null,
        runId: null,
        setBy: by,
        setAt: at,
      });
    }
    this.props.labels = [...known.values()];
    this.props.removedKeys = [...this.removedKeys, ...removed].filter(
      (key) => !known.has(key),
    );
    this.touch(at);
    return true;
  }

  public follow({ orgId, owner }: LabelWriter): boolean {
    if (this.orgId === orgId) {
      return false;
    }
    this.props.orgId = orgId;
    this.props.labels = this.labels.map((label) => ({
      ...label,
      setBy: owner,
    }));
    return true;
  }
}
