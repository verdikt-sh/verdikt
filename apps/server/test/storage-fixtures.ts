import type { NestExpressApplication } from "@nestjs/platform-express";

import type { AccountsFixtures } from "./accounts-fixtures";

export type ApplyWaiting = () => Promise<void>;

export async function waitingPoliciesOf(
  app: NestExpressApplication,
  fixtures: Pick<AccountsFixtures, "query">,
): Promise<ApplyWaiting> {
  const { StoragePruningService } =
    await import("~/storage/storage-pruning.service");
  const { StorageHoldService } = await import("~/storage/storage-hold.service");
  app.get(StorageHoldService, { strict: false }).noteApp();
  const pruning = app.get(StoragePruningService, { strict: false });
  return async () => {
    await fixtures.query(
      "update storage_policy set pending_at = now() - interval '1 minute' where pending_at is not null",
    );
    await pruning.pruneAll();
  };
}
