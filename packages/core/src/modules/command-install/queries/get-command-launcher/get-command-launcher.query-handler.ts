import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetCommandLauncherQuery } from "@repo/core/modules/command-install/queries/get-command-launcher/get-command-launcher.query";
import type { GetCommandLauncherResponseDto } from "@repo/core/modules/command-install/queries/get-command-launcher/get-command-launcher.response.dto";
import { CommandLauncherPlaceService } from "@repo/core/modules/command-install/services/command-launcher-place/command-launcher-place.service";

@QueryHandler(GetCommandLauncherQuery)
@Injectable()
export class GetCommandLauncherQueryHandler implements IQueryHandler<GetCommandLauncherQuery> {
  public constructor(private readonly place: CommandLauncherPlaceService) {}

  public execute(
    _query: GetCommandLauncherQuery,
  ): Promise<GetCommandLauncherResponseDto> {
    return this.place.find();
  }
}
