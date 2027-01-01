import { Query } from "@nestjs/cqrs";
import type { ListSignedOutOrganisationsResponseDto } from "@repo/core/modules/server/queries/list-signed-out-organisations/list-signed-out-organisations.response.dto";

export class ListSignedOutOrganisationsQuery extends Query<ListSignedOutOrganisationsResponseDto> {}
