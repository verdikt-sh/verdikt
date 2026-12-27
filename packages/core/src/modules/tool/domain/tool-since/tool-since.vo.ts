import { ValueObject } from "@repo/core/libs/ddd/value-object.base";

export interface ToolSinceProps {
  text: string;
}

const HOUR_MS = 60 * 60 * 1000;

const UNIT_MS: ReadonlyMap<string, number> = new Map([
  ["h", HOUR_MS],
  ["d", 24 * HOUR_MS],
  ["w", 7 * 24 * HOUR_MS],
]);

const AGO = /^(?<count>[1-9]\d{0,2})(?<unit>[hdw])$/u;

const DAY = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})$/u;

export class ToolSinceVO extends ValueObject<ToolSinceProps> {
  public startAt(now: Date): Date | null {
    return this.ago(now) ?? this.day(now);
  }

  protected validate(): void {
    return undefined;
  }

  private ago(now: Date): Date | null {
    const { count = "", unit = "" } = AGO.exec(this.props.text)?.groups ?? {};
    const unitMs = UNIT_MS.get(unit) ?? null;
    return unitMs === null
      ? null
      : new Date(now.getTime() - Number(count) * unitMs);
  }

  private day(now: Date): Date | null {
    const groups = DAY.exec(this.props.text)?.groups ?? null;
    if (groups === null) {
      return null;
    }
    const month = Number(groups.month) - 1;
    const start = new Date(Number(groups.year), month, Number(groups.day));
    return start.getMonth() === month && start <= now ? start : null;
  }
}
