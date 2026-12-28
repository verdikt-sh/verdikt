import { Injectable } from "@nestjs/common";
import {
  type CostDimension,
  type CostFilter,
  type CostKeep,
  type CostLabels,
  LABEL_DIMENSION_PREFIX,
  type LabelDimension,
} from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import type { Label } from "@repo/sdk/label";

export interface NamedNow {
  label: Label;
  now: Label;
}

export interface KnownLabels {
  labels: CostLabels;
  renamed: readonly NamedNow[];
}

const NO_VALUE = "";

@Injectable()
export class CostLabelDomainService {
  public keyIn(dimension: CostDimension): string | null {
    return dimension.startsWith(LABEL_DIMENSION_PREFIX)
      ? dimension.slice(LABEL_DIMENSION_PREFIX.length)
      : null;
  }

  public dimensionOf(key: string): LabelDimension {
    return `${LABEL_DIMENSION_PREFIX}${key}`;
  }

  public groupOf({ value }: Pick<Label, "value">): string {
    return value === null ? NO_VALUE : value.toLowerCase();
  }

  public dimensionsIn(labels: CostLabels): LabelDimension[] {
    const keys = [...labels.values()].flatMap((ofTask) => [...ofTask.keys()]);
    return [...new Set(keys)]
      .toSorted((one, other) => one.localeCompare(other, "en"))
      .map((key) => this.dimensionOf(key));
  }

  public usesLabels({ by, thenBy, filters }: CostKeep): boolean {
    return [by, thenBy, ...filters.map((filter) => filter.by)].some(
      (one) => one !== null && this.keyIn(one) !== null,
    );
  }

  public followed(
    { by, thenBy, filters }: CostKeep,
    known: KnownLabels,
  ): CostKeep {
    const first = this.followedGrouping(by, known);
    const second =
      thenBy === null ? null : this.followedGrouping(thenBy, known);
    return {
      by: first,
      thenBy: second === first ? null : second,
      filters: filters.map((filter) => this.followedFilter(filter, known)),
    };
  }

  private followedGrouping(
    dimension: CostDimension,
    { labels, renamed }: KnownLabels,
  ): CostDimension {
    const key = this.keyIn(dimension);
    if (key === null || [...labels.values()].some((one) => one.has(key))) {
      return dimension;
    }
    const now = renamed.find(
      ({ label }) => label.key === key && label.value === null,
    )?.now;
    return now === undefined ? dimension : this.dimensionOf(now.key);
  }

  private followedFilter(filter: CostFilter, known: KnownLabels): CostFilter {
    const key = this.keyIn(filter.by);
    if (key === null) {
      return filter;
    }
    const isOfKey = filter.in.every(
      (value) => value === null || value === NO_VALUE,
    );
    return {
      by: isOfKey ? this.followedGrouping(filter.by, known) : filter.by,
      in: [
        ...new Set(
          filter.in.map((value) => this.followedValue({ value, key }, known)),
        ),
      ],
    };
  }

  private followedValue(
    { value, key }: { value: string | null; key: string },
    { labels, renamed }: KnownLabels,
  ): string | null {
    const isCarried = [...labels.values()].some((ofTask) => {
      const carried = ofTask.get(key);
      return carried !== undefined && this.groupOf(carried) === value;
    });
    if (value === null || value === NO_VALUE || isCarried) {
      return value;
    }
    const now = renamed.find(
      ({ label }) =>
        label.key === key && this.groupOf(label) === value.toLowerCase(),
    )?.now;
    return now === undefined ? value.toLowerCase() : this.groupOf(now);
  }
}
