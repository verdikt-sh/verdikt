import type {
  Effort as CoreEffort,
  FirstLaunch as CoreFirstLaunch,
  Model as CoreModel,
  PermissionMode as CorePermissionMode,
  ReportWriter as CoreReportWriter,
  ShortcutChanges as CoreShortcutChanges,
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
  ReportWriter,
  SetPreferenceInput,
  Theme,
} from "@repo/sdk";
import type { ShortcutChanges } from "@repo/sdk/preference";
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

it("names the same writers of a report in the contract and in core", () => {
  expectTypeOf<ReportWriter>().toEqualTypeOf<CoreReportWriter>();
});

it("shapes the shortcuts the user changed the same way in the contract and in core", () => {
  expectTypeOf<ShortcutChanges>().toEqualTypeOf<CoreShortcutChanges>();
});

const ORGANISATION = "0193f5a0-7c1e-7a00-8000-000000000001";

it("passes every preference through both ways", () => {
  const shortcuts = { darwin: { find: [] } };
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
    notifyFlows: true,
    notifyComments: true,
    notifyStorage: true,
    notificationSound: false,
    reportWriter: "as-is",
    reportPostsWithGh: false,
    reportAttachesActions: false,
    currentOrganisation: ORGANISATION,
    shortcuts,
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
    { name: "notifyFlows", value: false },
    { name: "notifyComments", value: false },
    { name: "notifyStorage", value: false },
    { name: "notificationSound", value: true },
    { name: "reportWriter", value: "claude" },
    { name: "reportPostsWithGh", value: true },
    { name: "reportAttachesActions", value: true },
    { name: "currentOrganisation", value: ORGANISATION },
    { name: "currentOrganisation", value: null },
    { name: "shortcuts", value: shortcuts },
  ] satisfies SetPreferenceInput[]) {
    expect(toSetPreferenceCommand(input).props).toEqual(input);
  }
});
