import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import type { PruneLimits } from "~/storage/domain/row-prune";
import {
  DELETION_DELAY_MS,
  KEEP_ALL,
  limitsInForce,
  pruneLimitsOf,
} from "~/storage/domain/storage-policy";
import {
  LEFTOVERS_ERASED,
  STORAGE_PRUNED,
  type StoredKindName,
} from "~/storage/domain/stored-kind";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

export interface SizePrune {
  kind: StoredKindName;
  maxBytes: number;
  policyRevision: number;
  limitRevision: number;
}

@Injectable()
export class StoragePruningService {
  readonly #latest = new Map<StoredKindName, Promise<boolean>>();

  public constructor(
    private readonly kinds: StoredKindsService,
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: Pick<
      StoragePolicyRepositoryPort,
      "find" | "all" | "applyDue" | "resizePending"
    >,
    @Inject(StorageHoldService)
    private readonly hold: Pick<StorageHoldService, "isHeld">,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(LoggingService)
    private readonly logger: Pick<LoggingService, "info" | "warn">,
  ) {}

  public async pruneAll(): Promise<boolean> {
    let hasChanged = false;
    for (const { name } of this.kinds.all()) {
      hasChanged = (await this.prune(name)) || hasChanged;
    }
    await this.eraseLeftovers();
    return hasChanged;
  }

  public prune(name: StoredKindName): Promise<boolean> {
    return this.inTurn(name, async () => {
      const organizationId = this.accounts.organizationId();
      const isApplied = await this.policies.applyDue({
        organizationId,
        kind: name,
        at: this.clock.now(),
      });
      const policy = await this.policies.find(organizationId, name);
      if (policy !== null) {
        await this.pruneKind(
          name,
          pruneLimitsOf(policy.confirmed ? limitsInForce(policy) : KEEP_ALL, {
            now: this.clock.now(),
            grant: {
              organizationId,
              kind: name,
              policyRevision: policy.revision,
              limitRevision: null,
            },
          }),
        );
      }
      return isApplied;
    });
  }

  public async pruneUnder({
    kind,
    maxBytes,
    policyRevision,
    limitRevision,
  }: SizePrune): Promise<void> {
    await this.inTurn(kind, async () => {
      await this.pruneKind(kind, {
        keep: true,
        maxAgeDays: null,
        maxBytes,
        archivedBefore: null,
        grant: {
          organizationId: this.accounts.organizationId(),
          kind,
          policyRevision,
          limitRevision,
        },
      });
      return false;
    });
  }

  public async resizePending(): Promise<void> {
    const organizationId = this.accounts.organizationId();
    for (const policy of await this.policies.all(organizationId)) {
      const { kind, revision, pending } = policy;
      if (pending !== null) {
        try {
          const { bytes, count } = await this.kinds.get(kind).preview(
            pruneLimitsOf(pending.limits, {
              now: this.clock.now(),
              grant: null,
            }),
          );
          await this.policies.resizePending({
            organizationId,
            kind,
            revision,
            size: { bytes, count },
          });
        } catch (error) {
          this.logger.warn("a waiting deletion could not be measured", {
            kind,
            err: error,
          });
        }
      }
    }
  }

  private async eraseLeftovers(): Promise<void> {
    const before = new Date(this.clock.now().getTime() - DELETION_DELAY_MS);
    for (const leftovers of this.kinds.leftovers()) {
      let rows = 0;
      let bytes = 0;
      try {
        if (!(await this.hold.isHeld())) {
          await leftovers.erase(before, (deleted) => {
            rows += deleted.count;
            bytes += deleted.bytes;
          });
        }
      } catch (error) {
        this.logger.warn("the leftovers could not be erased", {
          leftovers: leftovers.name,
          err: error,
        });
      }
      if (rows > 0) {
        this.logger.info(LEFTOVERS_ERASED, {
          leftovers: leftovers.name,
          rows,
          bytes,
        });
      }
    }
  }

  private async pruneKind(
    kind: StoredKindName,
    limits: PruneLimits,
  ): Promise<void> {
    let rows = 0;
    let bytes = 0;
    try {
      await this.kinds.get(kind).prune(limits, (deleted) => {
        rows += deleted.count;
        bytes += deleted.bytes;
      });
    } finally {
      if (rows > 0) {
        this.logger.info(STORAGE_PRUNED, { kind, rows, bytes });
      }
    }
  }

  private inTurn(
    name: StoredKindName,
    work: () => Promise<boolean>,
  ): Promise<boolean> {
    const latest = (this.#latest.get(name) ?? Promise.resolve(false)).then(() =>
      this.unlessHeld(name, work),
    );
    this.#latest.set(name, latest);
    return latest;
  }

  private async unlessHeld(
    name: StoredKindName,
    work: () => Promise<boolean>,
  ): Promise<boolean> {
    try {
      return !(await this.hold.isHeld()) && (await work());
    } catch (error) {
      this.logger.warn("the storage of a kind could not be pruned", {
        kind: name,
        err: error,
      });
      return false;
    }
  }
}
