import type { StorageScope } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type { ServerKeepRule } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type {
  DeviceStorageChoices,
  KeepRules,
  ScopeChoices,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import type {
  SendingAnswer,
  SendKind,
} from "@repo/core/modules/device-storage/services/sending/sending.service";

export interface ScopeSending extends SendingAnswer {
  kind: SendKind;
}

export interface ScopeSettings {
  scope: StorageScope;
  chosen: ScopeChoices;
  keep: KeepRules;
  sends: ScopeSending[];
  serverKeeps: ServerKeepRule[] | null;
  isServerKeepsUnread: boolean;
}

export interface GetStorageChoicesResponseDto {
  isReadable: boolean;
  choices: Omit<
    DeviceStorageChoices,
    "defaults" | "personal" | "organisations"
  >;
  scopes: ScopeSettings[];
}
