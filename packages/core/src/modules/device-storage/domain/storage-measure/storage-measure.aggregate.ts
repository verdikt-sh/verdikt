import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { MeasuredValue } from "@repo/core/modules/device-storage/domain/storage-measure/storage-measure.types";

export interface StorageMeasureProps {
  value: MeasuredValue;
}

export const ITEMS_SUBJECT = "items:";

function subjectOf(value: MeasuredValue): string {
  if (value.type === "agent") {
    return `agent:${value.agent}`;
  }
  return value.type === "items"
    ? `${ITEMS_SUBJECT}${value.kind}`
    : `kind:${value.kind}`;
}

export class StorageMeasureAggregate extends Entity<StorageMeasureProps> {
  public static of(value: MeasuredValue, at: Date): StorageMeasureAggregate {
    return new StorageMeasureAggregate({
      id: subjectOf(value),
      props: { value },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get value(): MeasuredValue {
    return this.props.value;
  }

  public get measuredAt(): number {
    return this.updatedAt.getTime();
  }
}
