import type { SignedOutOrganisation } from "@repo/core/modules/server/domain/server/server.types";

export interface ListSignedOutOrganisationsResponseDto {
  organisations: SignedOutOrganisation[];
}
