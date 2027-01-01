import type { StorageScope } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type { ItemRef } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type {
  CustomRule,
  DeviceStorageChoices,
  KeepRules,
  ScopeChoices,
  StorageException,
} from "@repo/core/modules/preference/domain/preference/device-storage-choices.catalog";

export type {
  CustomRule,
  DeviceStorageChoices,
  KeepRules,
  ScopeChoices,
  StorageException,
};

export type KeepRuleName = keyof KeepRules;

export type SendChoiceKind = keyof ScopeChoices["send"];

export type DeviceSettings = Pick<
  DeviceStorageChoices,
  "maxBytes" | "atLimit" | "removeAgentFiles" | "loadOnHover"
>;

export interface NewCustomRule extends Omit<CustomRule, "id"> {
  id: string | null;
}

export type StorageChoicesChange =
  | {
      type: "choose";
      scope: StorageScope;
      keep: ScopeChoices["keep"];
      send: ScopeChoices["send"];
    }
  | {
      type: "inherit";
      scope: StorageScope;
      keep: readonly KeepRuleName[];
      send: readonly SendChoiceKind[];
    }
  | { type: "reset"; scope: StorageScope }
  | { type: "device"; settings: Partial<DeviceSettings> }
  | { type: "except"; exception: StorageException }
  | { type: "unexcept"; subject: Omit<StorageException["subject"], "name"> }
  | { type: "pin"; items: readonly ItemRef[] }
  | { type: "unpin"; items: readonly ItemRef[] }
  | { type: "save-rule"; rule: NewCustomRule }
  | { type: "remove-rule"; id: string };
