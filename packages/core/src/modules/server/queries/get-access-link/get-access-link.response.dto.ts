import type { AccessLink } from "@repo/core/modules/server/services/access-link/access-link.types";

export interface GetAccessLinkResponseDto {
  link: AccessLink | null;
  suggestedName: string | null;
}
