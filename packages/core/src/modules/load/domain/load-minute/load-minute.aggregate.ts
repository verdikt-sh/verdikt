import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  LoadGroupVO,
  type StoredLoadGroup,
} from "@repo/core/modules/load/domain/load-group/load-group.vo";
import type { LoadMinuteFigures } from "@repo/core/modules/load/domain/load.types";

export interface LoadMinuteProps {
  minute: Date;
  group: StoredLoadGroup;
  figures: LoadMinuteFigures;
}

export class LoadMinuteAggregate extends Entity<LoadMinuteProps> {
  public static idOf(minute: Date, group: StoredLoadGroup): string {
    return new LoadGroupVO(group).timedKey(minute);
  }

  public static record(props: LoadMinuteProps): LoadMinuteAggregate {
    return new LoadMinuteAggregate({
      id: LoadMinuteAggregate.idOf(props.minute, props.group),
      props: { ...props, group: { ...props.group } },
      createdAt: props.minute,
      updatedAt: props.minute,
    });
  }

  public get minute(): Date {
    return this.props.minute;
  }

  public get group(): StoredLoadGroup {
    return this.props.group;
  }

  public get figures(): LoadMinuteFigures {
    return this.props.figures;
  }
}
