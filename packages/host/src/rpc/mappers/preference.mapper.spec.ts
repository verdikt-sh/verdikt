import type {
  Effort as CoreEffort,
  FirstLaunch as CoreFirstLaunch,
  Model as CoreModel,
  PermissionMode as CorePermissionMode,
  Theme as CoreTheme,
} from "@repo/core/modules/preference/preference.service";
import type { HostTheme } from "@repo/host/host-protocol";
import {
  toPreferences,
  toSetPreferenceCommand,
} from "@repo/host/rpc/mappers/preference.mapper";
import type {
  Effort,
  FirstLaunch,
  Model,
  PermissionMode,
  SetPreferenceInput,
  Theme,
} from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

const REPO = "0190a3c2-7b1e-7c00-8000-0000000000aa";

it("names the same themes in the contract, in core and in the message the host sends its parent", () => {
  expectTypeOf<Theme>().toEqualTypeOf<CoreTheme>();
  expectTypeOf<HostTheme>().toEqualTypeOf<CoreTheme>();
});

it("names the same first launch states in the contract and in core", () => {
  expectTypeOf<FirstLaunch>().toEqualTypeOf<CoreFirstLaunch>();
});

it("names the same models, efforts and permission modes in the contract and in core", () => {
  expectTypeOf<Model>().toEqualTypeOf<CoreModel>();
  expectTypeOf<Effort>().toEqualTypeOf<CoreEffort>();
  expectTypeOf<PermissionMode>().toEqualTypeOf<CorePermissionMode>();
});

const ORGANISATION = "0193f5a0-7c1e-7a00-8000-000000000001";

it("passes every preference through both ways", () => {
  const preferences = {
    theme: "dark",
    firstLaunch: "done",
    lastRepo: REPO,
    model: "sonnet",
    effort: "max",
    permissionMode: "accept-edits",
    fastMode: true,
    notifyReplyFinished: true,
    notifyNeedsYou: false,
    notifyComments: true,
    notifyStorage: true,
    notificationSound: false,
    currentOrganisation: ORGANISATION,
  } as const;

  expect(toPreferences(preferences)).toEqual(preferences);
  expect(toPreferences({ ...preferences, lastRepo: null }).lastRepo).toBeNull();
  for (const input of [
    { name: "theme", value: "light" },
    { name: "firstLaunch", value: "done" },
    { name: "lastRepo", value: REPO },
    { name: "model", value: "haiku" },
    { name: "effort", value: "low" },
    { name: "permissionMode", value: "full-access" },
    { name: "fastMode", value: true },
    { name: "notifyReplyFinished", value: false },
    { name: "notifyNeedsYou", value: true },
    { name: "notifyComments", value: false },
    { name: "notifyStorage", value: false },
    { name: "notificationSound", value: true },
    { name: "currentOrganisation", value: ORGANISATION },
    { name: "currentOrganisation", value: null },
  ] satisfies SetPreferenceInput[]) {
    expect(toSetPreferenceCommand(input).props).toEqual(input);
  }
});
