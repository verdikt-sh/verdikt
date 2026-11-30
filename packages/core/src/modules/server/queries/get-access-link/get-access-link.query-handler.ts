import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetAccessLinkQuery } from "@repo/core/modules/server/queries/get-access-link/get-access-link.query";
import type { GetAccessLinkResponseDto } from "@repo/core/modules/server/queries/get-access-link/get-access-link.response.dto";
import { AccessLinkService } from "@repo/core/modules/server/services/access-link/access-link.service";

@QueryHandler(GetAccessLinkQuery)
@Injectable()
export class GetAccessLinkQueryHandler implements IQueryHandler<GetAccessLinkQuery> {
  public constructor(private readonly accessLinks: AccessLinkService) {}

  public async execute(
    _query: GetAccessLinkQuery,
  ): Promise<GetAccessLinkResponseDto> {
    const link = await this.accessLinks.current();
    return {
      link,
      suggestedName:
        link === null ? null : await this.accessLinks.suggestedName(),
    };
  }
}
