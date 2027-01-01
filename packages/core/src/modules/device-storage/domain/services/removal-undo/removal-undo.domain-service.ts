import { Injectable } from "@nestjs/common";
import type { StorageScope } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  PendingRemovalAggregate,
  Restores,
} from "@repo/core/modules/device-storage/domain/pending-removal/pending-removal.aggregate";
import {
  isRuled,
  type RuledKind,
} from "@repo/core/modules/device-storage/domain/services/keep-rule/keep-rule.domain-service";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type {
  DeviceStorageChoices,
  StorageChoicesChange,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";

export interface ChangedChoices {
  before: DeviceStorageChoices | null;
  after: DeviceStorageChoices;
}

export interface HeldRule {
  kind: RuledKind;
  scope: StorageScope;
  held: PendingRemovalAggregate | null;
}

@Injectable()
export class RemovalUndoDomainService {
  public constructor(private readonly chosen: StorageChoicesDomainService) {}

  public restoresOf(
    { before, after }: ChangedChoices,
    { kind, scope, held }: HeldRule,
  ): Restores {
    if (held !== null && held.restores.type !== "pin") {
      return held.restores;
    }
    if (before === null) {
      return { type: "pin" };
    }
    const { keep: was } = this.chosen.chosenIn(before, scope);
    const { keep: is } = this.chosen.chosenIn(after, scope);
    if (was[kind] === is[kind]) {
      return { type: "pin" };
    }
    return was[kind] === undefined
      ? { type: "inherit" }
      : { type: "choose", keep: { [kind]: was[kind] } };
  }

  public changeOf({
    kind,
    scope,
    shown,
    restores,
  }: PendingRemovalAggregate): StorageChoicesChange {
    if (restores.type === "choose") {
      return { type: "choose", scope, keep: restores.keep, send: {} };
    }
    return restores.type === "inherit" && isRuled(kind)
      ? { type: "inherit", scope, keep: [kind], send: [] }
      : { type: "pin", items: shown.map(({ id }) => ({ kind, id })) };
  }
}
