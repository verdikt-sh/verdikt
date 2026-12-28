import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type { SnapshotStep } from "@repo/core/modules/flow/domain/flow/flow.types";

const IGNORED_KEYS: ReadonlySet<string> = new Set([
  "root",
  "source",
  "skillVersions",
  "toolTrust",
]);

export interface StepDefinitionProps {
  step: SnapshotStep;
}

export class StepDefinitionVO extends ValueObject<StepDefinitionProps> {
  public isSameAs(other: StepDefinitionVO): boolean {
    return this.written() === other.written();
  }

  private written(): string {
    return JSON.stringify(this.props.step, (key, value: unknown) => {
      if (IGNORED_KEYS.has(key)) {
        return undefined;
      }
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return value;
      }
      return Object.fromEntries(
        Object.entries(value).toSorted(([one], [other]) =>
          one.localeCompare(other),
        ),
      );
    });
  }

  protected validate(): void {}
}
