import { Query } from "@nestjs/cqrs";
import type { ListDevicesResponseDto } from "@repo/core/modules/server/queries/list-devices/list-devices.response.dto";

export interface ListDevicesProps {
  orgId: string;
}

export class ListDevicesQuery extends Query<ListDevicesResponseDto> {
  public constructor(public readonly props: ListDevicesProps) {
    super();
  }
}
