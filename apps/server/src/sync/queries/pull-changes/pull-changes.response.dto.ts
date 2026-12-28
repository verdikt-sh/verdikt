import type { SyncHistory } from "@repo/server-contract/sync.contract";

import type { ChangePage } from "~/sync/database/sync.repository.port";

export interface PullChangesResponseDto extends ChangePage {
  history: SyncHistory | null;
}
