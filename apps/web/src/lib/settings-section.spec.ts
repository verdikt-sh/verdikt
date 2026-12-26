import { beforeEach, expect, it, vi } from "vitest";

import type * as SettingsSections from "~/lib/settings-section";

type SettingsSectionModule = typeof SettingsSections;

let sections: SettingsSectionModule;

beforeEach(async () => {
  vi.resetModules();
  sections = await import("~/lib/settings-section");
});

it("opens General while no section has been visited", () => {
  expect(sections.lastSettingsSection()).toBe("general");
});

it("opens the last section visited", () => {
  sections.rememberSettingsSection("shortcuts");
  sections.rememberSettingsSection("secrets");

  expect(sections.lastSettingsSection()).toBe("secrets");
});

it("gives each section its own address under /settings, and finds it back", () => {
  for (const section of sections.SETTINGS_SECTIONS) {
    expect(sections.settingsPath(section)).toBe(`/settings/${section}`);
    expect(sections.settingsSectionAt(`/settings/${section}`)).toBe(section);
  }
});

it("finds no section outside Settings", () => {
  expect(sections.settingsSectionAt("/settings")).toBeNull();
  expect(sections.settingsSectionAt("/settings/unknown")).toBeNull();
  expect(sections.settingsSectionAt("/")).toBeNull();
});

it.each([
  ["about", "general"],
  ["reports", "general"],
  ["claude-code", "agents"],
  ["editor", "open-in"],
  ["unknown", null],
])("knows where the old section %s went", (name, section) => {
  expect(sections.movedSettingsSection(name)).toBe(section);
});
