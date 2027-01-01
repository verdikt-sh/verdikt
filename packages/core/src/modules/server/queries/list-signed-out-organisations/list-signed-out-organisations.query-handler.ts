import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListSignedOutOrganisationsQuery } from "@repo/core/modules/server/queries/list-signed-out-organisations/list-signed-out-organisations.query";
import type { ListSignedOutOrganisationsResponseDto } from "@repo/core/modules/server/queries/list-signed-out-organisations/list-signed-out-organisations.response.dto";
import { SignedOutOrganisationsService } from "@repo/core/modules/server/services/signed-out-organisations/signed-out-organisations.service";

@QueryHandler(ListSignedOutOrganisationsQuery)
@Injectable()
export class ListSignedOutOrganisationsQueryHandler implements IQueryHandler<ListSignedOutOrganisationsQuery> {
  public constructor(
    private readonly signedOut: SignedOutOrganisationsService,
  ) {}

  public async execute(): Promise<ListSignedOutOrganisationsResponseDto> {
    return { organisations: await this.signedOut.list() };
  }
}
