import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { LabelNamesAggregate } from "@repo/core/modules/label/domain/label-names/label-names.aggregate";
import { LabelRefusedException } from "@repo/core/modules/label/domain/label-set/label-set.exceptions";
import type {
  LabelChange,
  LabelFill,
  LabelSource,
  LabelWriter,
  WrittenLabel,
} from "@repo/core/modules/label/domain/label-set/label-set.types";
import {
  type Label,
  LABEL_REFUSALS,
  readLabelParts,
  sameLabel,
} from "@repo/sdk/label";

export interface LabelSetProps {
  orgId: string;
  labels: readonly WrittenLabel[];
  changedKeys: readonly string[];
  changedBy: string;
}

export interface EmptyLabelSetInput {
  taskId: string;
  orgId: string;
  at: Date;
}

export interface LabelChangeByHand extends LabelChange {
  by: string;
  at: Date;
  names: LabelNamesAggregate;
}

export interface LabelFilling extends LabelSource {
  label: Label;
  by: string;
  again: boolean;
  at: Date;
  names: LabelNamesAggregate;
}

export interface ReplacedFill extends LabelSource {
  label: Label;
}

export interface ReceivedLabels {
  orgId: string;
  labels: readonly WrittenLabel[];
}

export interface LabelSetMove extends LabelWriter {
  left: LabelNamesAggregate;
  reached: LabelNamesAggregate;
}

function isWrittenAlike(one: WrittenLabel, other: WrittenLabel): boolean {
  return (
    one.value === other.value &&
    one.origin === other.origin &&
    one.originName === other.originName &&
    one.setBy === other.setBy &&
    one.setAt.getTime() === other.setAt.getTime()
  );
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
      props: { orgId, labels: [], changedKeys: [], changedBy: "" },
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

  public get changedKeys(): readonly string[] {
    return this.props.changedKeys;
  }

  public get changedBy(): string {
    return this.props.changedBy;
  }

  public get removedKeys(): readonly string[] {
    const keys = new Set(this.labels.map(({ key }) => key));
    return this.changedKeys.filter((key) => !keys.has(key));
  }

  public changeByHand({
    set,
    remove,
    by,
    at,
    names,
  }: LabelChangeByHand): boolean {
    const asked = new Map(
      set
        .map((label) => names.shownFor(readOrRefuse(label)))
        .map((label) => [label.key, label]),
    );
    const shown = new Map(
      names.shown(this.labels).map((label) => [label.key, label]),
    );
    const placed = [...asked.values()].filter(({ key, value }) => {
      const label = shown.get(key);
      return label?.value !== value || label.origin !== "hand";
    });
    const removed = remove.filter((key) => shown.has(key) && !asked.has(key));
    if (removed.length === 0 && placed.length === 0) {
      return false;
    }
    const kept = this.keptBeside(
      { placed: new Set(placed.map(({ key }) => key)), removed },
      names,
    );
    this.write(
      [
        ...kept,
        ...placed.map((label) => ({
          ...label,
          origin: "hand" as const,
          originName: null,
          runId: null,
          setBy: by,
          setAt: names.visibleFrom(label, at),
        })),
      ],
      at,
    );
    this.props.changedBy = by;
    return true;
  }

  public fillIn({
    label,
    origin,
    name,
    runId,
    again,
    by,
    at,
    names,
  }: LabelFilling): LabelFill {
    const asked = names.shownFor(readOrRefuse(label));
    const shown =
      names.shown(this.labels).find(({ key }) => key === asked.key) ?? null;
    if (shown !== null && sameLabel(shown, asked)) {
      return { kind: "same" };
    }
    if (shown === null && again) {
      return { kind: "removed" };
    }
    const isOfSameRun =
      shown !== null &&
      shown.origin !== "hand" &&
      runId !== null &&
      shown.runId === runId;
    if (shown !== null && !isOfSameRun) {
      return { kind: "kept", label: { key: shown.key, value: shown.value } };
    }
    const kept = this.keptBeside(
      { placed: new Set([asked.key]), removed: [] },
      names,
    );
    this.write(
      [
        ...kept,
        {
          ...asked,
          origin,
          originName: name,
          runId,
          setBy: by,
          setAt: names.visibleFrom(asked, at),
        },
      ],
      at,
    );
    this.props.changedBy = by;
    return { kind: "filled" };
  }

  public follow({ orgId, owner, left, reached }: LabelSetMove): boolean {
    if (this.orgId === orgId) {
      return false;
    }
    this.props.orgId = orgId;
    this.write(
      left.shown(this.labels).map((label) => ({
        ...label,
        setBy: owner,
        setAt: reached.visibleFrom(label, label.setAt),
      })),
      this.updatedAt,
    );
    this.props.changedBy = owner;
    this.changed(this.labels.map(({ key }) => key));
    return true;
  }

  public receive(
    { orgId, labels }: ReceivedLabels,
    { waiting, at }: { waiting: ReadonlySet<string>; at: Date },
  ): boolean {
    const moved = this.orgId !== orgId;
    const held = new Map(this.labels.map((label) => [label.key, label]));
    this.props.orgId = orgId;
    this.write(
      [
        ...this.labels.filter(({ key }) => waiting.has(key)),
        ...labels
          .filter(({ key }) => !waiting.has(key))
          .map((label) => {
            const known = held.get(label.key);
            return known !== undefined && isWrittenAlike(known, label)
              ? known
              : label;
          }),
      ],
      at,
    );
    if (moved) {
      this.changed(this.labels.map(({ key }) => key));
    }
    return this.changedKeys.length > 0;
  }

  public fillsReplacedBy(
    received: readonly Label[],
    keys: ReadonlySet<string>,
  ): ReplacedFill[] {
    return this.labels.flatMap(({ key, value, origin, originName, runId }) => {
      const other = received.find((label) => label.key === key);
      return !keys.has(key) ||
        origin === "hand" ||
        origin === "agent" ||
        other === undefined ||
        sameLabel(other, { key, value })
        ? []
        : [
            {
              label: { key, value },
              origin,
              name: originName ?? origin,
              runId,
            },
          ];
    });
  }

  private keptBeside(
    { placed, removed }: { placed: ReadonlySet<string>; removed: string[] },
    names: LabelNamesAggregate,
  ): WrittenLabel[] {
    const changed = new Set([...placed, ...removed]);
    const kept = new Map<string, { label: WrittenLabel; since: number }>();
    for (const label of this.labels) {
      const now = names.shownOf(label);
      const loses = placed.has(label.key);
      if ((now === null && loses) || (now !== null && changed.has(now.key))) {
        continue;
      }
      const written =
        now !== null && loses
          ? { ...now, setAt: names.visibleFrom(now, now.setAt) }
          : label;
      const since = now === null ? 0 : now.setAt.getTime();
      const taken = kept.get(written.key);
      if (taken === undefined || taken.since < since) {
        kept.set(written.key, { label: written, since });
      }
    }
    return [...kept.values()].map(({ label }) => label);
  }

  private write(labels: readonly WrittenLabel[], at: Date): void {
    const before = new Map(this.labels.map((label) => [label.key, label]));
    const after = new Map(labels.map((label) => [label.key, label]));
    this.changed([
      ...[...before.keys()].filter((key) => !after.has(key)),
      ...labels
        .filter((label) => {
          const known = before.get(label.key);
          return known === undefined || !isWrittenAlike(known, label);
        })
        .map(({ key }) => key),
    ]);
    this.props.labels = labels.toSorted((one, other) =>
      one.key < other.key ? -1 : 1,
    );
    this.touch(at);
  }

  private changed(keys: readonly string[]): void {
    this.props.changedKeys = [...new Set([...this.changedKeys, ...keys])];
  }
}
