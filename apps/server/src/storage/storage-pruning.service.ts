import { Inject, Injectable } from "@nestjs/common";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import type { StoredKindName } from "~/storage/domain/stored-kind";
import { StoredKindsService } from "~/storage/stored-kinds.service";

@Injectable()
export class StoragePruningService {
  #latest: Promise<void> = Promise.resolve();

  public constructor(
    private readonly kinds: StoredKindsService,
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: Pick<StoragePolicyRepositoryPort, "find">,
    private readonly accounts: AccountsService,
    @Inject(LoggingService)
    private readonly logger: Pick<LoggingService, "warn">,
  ) {}

  public async pruneAll(): Promise<void> {
    for (const { name } of this.kinds.all()) {
      await this.prune(name);
    }
  }

  public prune(name: StoredKindName): Promise<void> {
    this.#latest = this.#latest.then(() => this.pruneNow(name));
    return this.#latest;
  }

  private async pruneNow(name: StoredKindName): Promise<void> {
    try {
      const policy = await this.policies.find(
        this.accounts.organizationId(),
        name,
      );
      if (policy?.confirmed === true) {
        await this.kinds.get(name).prune(policy);
      }
    } catch (error) {
      this.logger.warn("the storage of a kind could not be pruned", {
        kind: name,
        err: error,
      });
    }
  }
}
