import { Entity } from "@repo/core/libs/ddd/entity.base";
import { LabelNamedSinceException } from "@repo/core/modules/label/domain/label-names/label-names.exceptions";
import type {
  LabelName,
  LabelNameUndo,
  LabelRedirect,
  RenamedLabel,
} from "@repo/core/modules/label/domain/label-names/label-names.types";
import type { WrittenLabel } from "@repo/core/modules/label/domain/label-set/label-set.types";
import {
  type Label,
  labelIdentity,
  labelText,
  sameLabel,
} from "@repo/sdk/label";

export interface LabelNamesProps {
  names: ReadonlyMap<string, LabelName>;
  changed: ReadonlySet<string>;
}

export type LabelNamesLookup = (orgId: string) => LabelNamesAggregate;

interface Naming {
  by: string;
  at: Date;
}

export interface LabelRename extends Naming {
  from: Label;
  to: Label;
}

export interface LabelHide extends Naming {
  label: Label;
  written: readonly WrittenLabel[];
}

export interface LabelRenamePlan {
  target: Label;
  undo: LabelNameUndo[];
}

type NameChange = Partial<
  Pick<LabelRedirect, "toKey" | "toValue" | "hiddenBefore" | "deleted">
>;

interface TrailStep {
  label: Label;
  name: LabelName | null;
}

function later(one: Date, other: Date): Date {
  return one > other ? one : other;
}

function justAfter(at: Date): Date {
  return new Date(at.getTime() + 1);
}

function redirects({ toKey, toValue }: LabelRedirect): boolean {
  return toKey !== null || toValue !== null;
}

function isNamedAlike(one: LabelName, other: LabelName): boolean {
  return (
    one.toKey === other.toKey &&
    one.toValue === other.toValue &&
    one.hiddenBefore?.getTime() === other.hiddenBefore?.getTime() &&
    one.namedAt.getTime() === other.namedAt.getTime() &&
    one.namedBy === other.namedBy &&
    one.deleted === other.deleted
  );
}

function unnamed({ key, value }: Label, namedAt: Date): LabelRedirect {
  return {
    key,
    value,
    toKey: null,
    toValue: null,
    hiddenBefore: null,
    namedAt,
    deleted: true,
  };
}

export class LabelNamesAggregate extends Entity<LabelNamesProps> {
  public static empty(orgId: string): LabelNamesAggregate {
    const never = new Date(0);
    return new LabelNamesAggregate({
      id: orgId,
      props: { names: new Map(), changed: new Set() },
      createdAt: never,
      updatedAt: never,
    });
  }

  public static lookup(
    known: readonly LabelNamesAggregate[],
  ): LabelNamesLookup {
    const byOrganisation = new Map(known.map((names) => [names.orgId, names]));
    return (orgId) =>
      byOrganisation.get(orgId) ?? LabelNamesAggregate.empty(orgId);
  }

  public get orgId(): string {
    return this.id;
  }

  public get names(): readonly LabelName[] {
    return [...this.props.names.values()];
  }

  public get renamed(): RenamedLabel[] {
    return this.names.flatMap((name) => {
      const { key, value } = name;
      return name.deleted || !redirects(name)
        ? []
        : [{ label: { key, value }, now: this.shownFor({ key, value }) }];
    });
  }

  public get changedNames(): readonly LabelName[] {
    return [...this.props.changed].flatMap((identity) => {
      const name = this.props.names.get(identity);
      return name === undefined ? [] : [name];
    });
  }

  public rename({ from, to, by, at }: LabelRename): LabelRenamePlan {
    const shown = this.shownFor(to);
    const leadsBack = sameLabel(shown, from);
    const target = leadsBack ? to : shown;
    if (labelText(target) === labelText(from)) {
      return { target, undo: [] };
    }
    const naming = { by, at: this.visibleFrom(target, at) };
    const hidden =
      this.props.names.get(labelIdentity(to))?.hiddenBefore ?? null;
    const undo =
      leadsBack && !sameLabel(to, from)
        ? [
            this.change(to, {
              ...naming,
              toKey: null,
              toValue: null,
              deleted: hidden === null,
            }),
          ]
        : [];
    undo.push(
      this.change(from, {
        ...naming,
        toKey: from.value === null ? target.key : null,
        toValue: target.value,
        deleted: false,
      }),
    );
    return { target, undo };
  }

  public hide({ label, written, by, at }: LabelHide): LabelNameUndo[] {
    const hiddenBefore = [
      ...written.map(({ setAt }) => setAt),
      ...this.names.map(({ namedAt }) => namedAt),
    ].reduce((before, known) => later(before, justAfter(known)), at);
    return [
      this.change(label, {
        by,
        at: hiddenBefore,
        hiddenBefore,
        deleted: false,
      }),
    ];
  }

  public undo(
    changes: readonly LabelNameUndo[],
    { by, at }: { by: string; at: Date },
  ): void {
    const untouched = changes.filter(
      ({ before, changedAt }) =>
        this.props.names.get(labelIdentity(before))?.namedAt.getTime() ===
        changedAt.getTime(),
    );
    if (untouched.length === 0 && changes.length > 0) {
      throw new LabelNamedSinceException("these names changed since");
    }
    for (const { before } of untouched) {
      this.put({ ...before, namedBy: by }, at);
    }
  }

  public receive(names: readonly LabelName[]): void {
    for (const name of names) {
      const known = this.props.names.get(labelIdentity(name));
      if (known === undefined || !isNamedAlike(known, name)) {
        this.put(name, name.namedAt);
      }
    }
  }

  public shownFor(label: Label): Label {
    return this.trail(label).at(-1)?.label ?? label;
  }

  public shown(written: readonly WrittenLabel[]): WrittenLabel[] {
    const byKey = new Map<string, WrittenLabel>();
    for (const label of written) {
      const shown = this.shownOf(label);
      const taken = shown === null ? undefined : byKey.get(shown.key);
      if (
        shown !== null &&
        (taken === undefined || taken.setAt < label.setAt)
      ) {
        byKey.set(shown.key, shown);
      }
    }
    return [...byKey.values()].toSorted((one, other) =>
      one.key < other.key ? -1 : 1,
    );
  }

  public shownOf(label: WrittenLabel): WrittenLabel | null {
    let since = label.setAt;
    let shown: Label = label;
    for (const step of this.trail(label)) {
      const { name } = step;
      if (
        name !== null &&
        name.hiddenBefore !== null &&
        since < name.hiddenBefore
      ) {
        return null;
      }
      since = name === null ? since : later(since, name.namedAt);
      shown = step.label;
    }
    return { ...label, key: shown.key, value: shown.value };
  }

  public visibleFrom(label: Label, at: Date): Date {
    return this.trail(label).reduce(
      (from, { name }) => later(from, name?.hiddenBefore ?? from),
      at,
    );
  }

  private trail(label: Label): TrailStep[] {
    const steps: TrailStep[] = [];
    const passed = new Set<string>();
    let shown: Label = { key: label.key, value: label.value };
    for (;;) {
      const identity = labelIdentity(shown);
      const known = passed.has(identity)
        ? undefined
        : this.props.names.get(identity);
      const name = known === undefined || known.deleted ? null : known;
      steps.push({ label: shown, name });
      if (name === null || !redirects(name)) {
        return steps;
      }
      passed.add(identity);
      shown =
        name.value === null
          ? { key: name.toKey ?? shown.key, value: null }
          : { key: shown.key, value: name.toValue };
    }
  }

  private change(
    label: Label,
    { by, at, ...change }: Naming & NameChange,
  ): LabelNameUndo {
    const known = this.props.names.get(labelIdentity(label));
    const before = known ?? unnamed(label, at);
    const changedAt =
      known === undefined ? at : later(at, justAfter(known.namedAt));
    this.put(
      {
        ...(before.deleted ? unnamed(before, at) : before),
        ...change,
        namedAt: changedAt,
        namedBy: by,
      },
      changedAt,
    );
    return { before, changedAt };
  }

  private put(name: LabelName, at: Date): void {
    const identity = labelIdentity(name);
    this.props.names = new Map(this.props.names).set(identity, name);
    this.props.changed = new Set(this.props.changed).add(identity);
    this.touch(at);
  }
}
