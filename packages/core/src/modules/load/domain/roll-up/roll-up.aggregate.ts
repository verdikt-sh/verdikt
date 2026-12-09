import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  LoadGroupVO,
  type StoredLoadGroup,
} from "@repo/core/modules/load/domain/load-group/load-group.vo";
import type { RollUpFigures } from "@repo/core/modules/load/domain/load.types";

export interface RollUpProps {
  hour: Date;
  group: StoredLoadGroup;
  figures: RollUpFigures;
}

export class RollUpAggregate extends Entity<RollUpProps> {
  public static idOf(hour: Date, group: StoredLoadGroup): string {
    return new LoadGroupVO(group).timedKey(hour);
  }

  public static make(props: RollUpProps): RollUpAggregate {
    return new RollUpAggregate({
      id: RollUpAggregate.idOf(props.hour, props.group),
      props: { ...props, group: { ...props.group } },
      createdAt: props.hour,
      updatedAt: props.hour,
    });
  }

  public get hour(): Date {
    return this.props.hour;
  }

  public get group(): StoredLoadGroup {
    return this.props.group;
  }

  public get figures(): RollUpFigures {
    return this.props.figures;
  }
}
