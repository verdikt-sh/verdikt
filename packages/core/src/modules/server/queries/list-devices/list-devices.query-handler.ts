import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListDevicesQuery } from "@repo/core/modules/server/queries/list-devices/list-devices.query";
import type { ListDevicesResponseDto } from "@repo/core/modules/server/queries/list-devices/list-devices.response.dto";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(ListDevicesQuery)
@Injectable()
export class ListDevicesQueryHandler implements IQueryHandler<ListDevicesQuery> {
  public constructor(private readonly server: ServerService) {}

  public async execute({
    props,
  }: ListDevicesQuery): Promise<ListDevicesResponseDto> {
    return { devices: await this.server.listDevices(props.orgId) };
  }
}
