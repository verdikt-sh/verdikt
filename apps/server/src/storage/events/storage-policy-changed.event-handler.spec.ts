import type { EventBus } from "@nestjs/cqrs";
import { expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import { StorageChangedEvent } from "~/storage/domain/storage-changed.event";
import { StoragePolicyChangedEvent } from "~/storage/domain/storage-policy-changed.event";
import type { StorageHoldService } from "~/storage/storage-hold.service";
import type { StoragePruningService } from "~/storage/storage-pruning.service";
import type { StorageTickService } from "~/storage/storage-tick.service";

import { StoragePolicyChangedEventHandler } from "./storage-policy-changed.event-handler";

it("prunes the kind whose policy changed, measures what is left, then says the storage changed", async () => {
  const done: string[] = [];
  const published: unknown[] = [];
  const handler = new StoragePolicyChangedEventHandler(
    {
      prune: (kind: string) => {
        done.push(`prune ${kind}`);
        return Promise.resolve();
      },
    } as unknown as StoragePruningService,
    {
      measureAgain: () => {
        done.push("measure");
        return Promise.resolve();
      },
    } as unknown as StorageTickService,
    {
      mark: () => {
        done.push("mark");
        return Promise.resolve();
      },
    } as unknown as StorageHoldService,
    { organizationId: () => "org-1" } as AccountsService,
    {
      publish: (event: unknown) => {
        done.push("publish");
        published.push(event);
      },
    } as unknown as EventBus,
  );

  await handler.handle(new StoragePolicyChangedEvent("frictions"));

  expect(done).toEqual(["mark", "prune frictions", "measure", "publish"]);
  expect(published).toEqual([new StorageChangedEvent("org-1")]);
});
