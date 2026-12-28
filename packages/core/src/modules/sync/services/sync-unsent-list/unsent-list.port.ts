import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";

export const UNSENT_LIST = Symbol("UNSENT_LIST");

export interface UnsentListPort {
  list(orgId: string): Promise<UnsentItemResponseDto[]>;
}
