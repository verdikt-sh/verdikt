import type {
  DeviceFamily,
  DeviceKind,
  DeviceStorageChoices,
  DeviceStorageOverview,
  KeepRuleName,
  ScopeSettings,
} from "@repo/sdk";

import {
  isOrganisationScope,
  type NameOfScope,
} from "~/features/settings/lib/send-choices";
import { defaultScopeOf } from "~/features/settings/lib/storage-change";
import { DEFAULT_SCOPE } from "~/lib/storage-search";

export type SizeShown = number | "waiting" | "unread";

export type StorageView = {
  scope: string;
  isDefault: boolean;
  orgId: string | null;
  name: string;
  settings: ScopeSettings;
  defaults: ScopeSettings;
  choices: DeviceStorageChoices;
  organisations: readonly ScopeSettings[];
  nameOf: NameOfScope;
};

export function storageViewOf({
  choices,
  asked,
  nameOf,
}: {
  choices: DeviceStorageChoices;
  asked: string;
  nameOf: NameOfScope;
}): StorageView | null {
  const defaults = defaultScopeOf(choices);
  if (defaults === null) {
    return null;
  }
  const settings =
    choices.scopes.find(({ scope }) => scope === asked) ?? defaults;
  const { scope } = settings;
  return {
    scope,
    isDefault: scope === DEFAULT_SCOPE,
    orgId: isOrganisationScope(scope) ? scope : null,
    name: nameOf(scope),
    settings,
    defaults,
    choices,
    organisations: choices.scopes.filter((one) =>
      isOrganisationScope(one.scope),
    ),
    nameOf,
  };
}

export function sizeOfKind(
  overview: DeviceStorageOverview | null,
  { kind, scope }: { kind: DeviceKind; scope: string },
): SizeShown {
  const known = overview?.kinds.find((one) => one.kind === kind);
  if (known === undefined) {
    return "waiting";
  }
  if (known.size === null) {
    return known.isUnread ? "unread" : "waiting";
  }
  return scope === DEFAULT_SCOPE
    ? known.size.bytes
    : (known.size.byScope.find((one) => one.scope === scope)?.bytes ?? 0);
}

export function sizeOfFamily(
  overview: DeviceStorageOverview | null,
  { family, scope }: { family: DeviceFamily; scope: string },
): SizeShown {
  const kinds = (overview?.kinds ?? []).filter((one) => one.family === family);
  const sizes = kinds.map(({ kind }) => sizeOfKind(overview, { kind, scope }));
  const known = sizes.filter((size) => typeof size === "number");
  if (known.length > 0) {
    return known.reduce((sum, bytes) => sum + bytes, 0);
  }
  return sizes.length > 0 && sizes.every((size) => size === "unread")
    ? "unread"
    : "waiting";
}

export function isPartlyUnread(
  overview: DeviceStorageOverview | null,
): boolean {
  return (overview?.kinds ?? []).some(
    ({ size, isUnread }) => size === null && isUnread,
  );
}

export function isPartlyMeasured(
  overview: DeviceStorageOverview | null,
): boolean {
  return (
    overview?.isMeasuring === true &&
    overview.kinds.some(({ size, isUnread }) => size === null && !isUnread)
  );
}

export function oldestMeasure(
  overview: DeviceStorageOverview | null,
): number | null {
  const times = (overview?.kinds ?? []).flatMap(({ measuredAt }) =>
    measuredAt === null ? [] : [Date.parse(measuredAt)],
  );
  return times.length === 0 ? null : Math.min(...times);
}

export function scopesThatDiffer(
  { isDefault, choices }: StorageView,
  name: KeepRuleName,
): string[] {
  return isDefault
    ? choices.scopes
        .filter(
          ({ scope, chosenKeep }) =>
            scope !== DEFAULT_SCOPE && chosenKeep.includes(name),
        )
        .map(({ scope }) => scope)
    : [];
}
