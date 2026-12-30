import { beforeEach, expect, it, vi } from "vitest";

import type * as SettingsSections from "~/lib/settings-section";

type SettingsSectionModule = typeof SettingsSections;

let sections: SettingsSectionModule;

beforeEach(async () => {
  vi.resetModules();
  sections = await import("~/lib/settings-section");
});

it("opens General while no page has been visited", () => {
  expect(sections.lastSettingsPage()).toBe("/settings/general");
});

it("opens the last page visited, an organisation's included", () => {
  sections.rememberSettingsPage("/settings/shortcuts");
  sections.rememberSettingsPage("/settings/organizations/org-1/secrets");

  expect(sections.lastSettingsPage()).toBe(
    "/settings/organizations/org-1/secrets",
  );
});

it.each([
  "/settings",
  "/settings/unknown",
  "/settings/organization",
  "/settings/secrets",
  "/settings/organization/connect",
  "/settings/organizations/org-1/unknown",
  "/settings/organizations//secrets",
  "/",
])("remembers no page at %s", (pathname) => {
  sections.rememberSettingsPage("/settings/appearance");

  sections.rememberSettingsPage(pathname);

  expect(sections.lastSettingsPage()).toBe("/settings/appearance");
});

it("gives each section its own address under /settings", () => {
  for (const section of sections.SETTINGS_SECTIONS) {
    expect(sections.settingsPath(section)).toMatch(/^\/settings\//u);
  }
  expect(sections.settingsPath("general")).toBe("/settings/general");
  expect(sections.settingsPath("organizations")).toBe(
    "/settings/organizations",
  );
  expect(sections.settingsPath("common-secrets")).toBe(
    "/settings/common/secrets",
  );
  expect(sections.settingsPath("personal-secrets")).toBe(
    "/settings/personal/secrets",
  );
});

it("gives the secrets of each space their own page", () => {
  expect(sections.secretsLink({ common: true })).toEqual({
    to: "/settings/common/secrets",
  });
  expect(sections.secretsLink({ space: null })).toEqual({
    to: "/settings/personal/secrets",
  });
  expect(sections.secretsLink({ space: "org-1" })).toEqual({
    to: "/settings/organizations/$orgId/secrets",
    params: { orgId: "org-1" },
  });
});

it("labels and links the pages of an organisation once, for the nav and the search", () => {
  expect(
    sections
      .organisationPages({ orgId: "org-1", name: "Northwind" })
      .map(({ label, link }) => ({ label, link })),
  ).toEqual([
    {
      label: "Organization",
      link: {
        to: "/settings/organizations/$orgId",
        params: { orgId: "org-1" },
      },
    },
    {
      label: "Secrets",
      link: {
        to: "/settings/organizations/$orgId/secrets",
        params: { orgId: "org-1" },
      },
    },
  ]);
});

it("finds an organisation's pages by its name", () => {
  for (const { words } of sections.organisationPages({
    orgId: "org-1",
    name: "Northwind",
  })) {
    expect(words).toContain("Northwind");
  }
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
