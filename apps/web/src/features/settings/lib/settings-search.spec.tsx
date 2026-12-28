import { expect, it } from "vitest";

import {
  searchableSettings,
  settingsMatching,
} from "~/features/settings/lib/settings-search";

const SETTINGS = searchableSettings({
  platform: "darwin",
  organization: "Northwind",
  inOrganisation: true,
  severalAccounts: true,
});

function titles(query: string): string[] {
  return settingsMatching(SETTINGS, query).map(({ title }) => title);
}

it.each([
  ["sound", "Play a sound"],
  ["comments", "Comments"],
  ["effort", "Default effort"],
  ["version", "Updates"],
  ["bug claude", "Who writes the issue"],
  ["new task", "New task"],
  ["theme", "Light theme"],
  ["nord", "Dark theme"],
  ["default editor", "Open in"],
  ["invite", "Organization"],
  ["northwind", "Organization"],
  ["join", "Organization"],
  ["sync", "Organization"],
  ["licence", "General"],
])("finds %s as %s first", (query, title) => {
  expect(titles(query)[0]).toBe(title);
});

it("puts a title that matches before a setting that only means the same", () => {
  const found = titles("claude");

  expect(found[0]).toBe("Claude accounts");
  expect(found).toContain("Agents");
});

it("leaves out what only an organization can tell when there is none", () => {
  const alone = searchableSettings({
    platform: "darwin",
    organization: "Connect…",
    inOrganisation: false,
    severalAccounts: false,
  }).map(({ title }) => title);

  expect(alone).toContain("Needs you");
  expect(alone).not.toContain("Comments");
  expect(alone).not.toContain("Storage almost full");
});

it("finds the account of each space only when there are several accounts", () => {
  expect(titles("claude accounts")[0]).toBe("Claude accounts");
  expect(titles("account of each space")[0]).toBe("Account of each space");
  expect(
    searchableSettings({
      platform: "darwin",
      organization: "Northwind",
      inOrganisation: true,
      severalAccounts: false,
    }).map(({ title }) => title),
  ).not.toContain("Account of each space");
});

it("finds nothing for what no setting is about", () => {
  expect(titles("zzgl")).toEqual([]);
});

function titlesOn(platform: string): string[] {
  return searchableSettings({
    platform,
    organization: "Northwind",
    inOrganisation: true,
    severalAccounts: true,
  }).map(({ title }) => title);
}

it("leaves out the shortcuts the platform does not have", () => {
  expect(titlesOn("linux")).toContain("Paste in the terminal");
  expect(titlesOn("darwin")).not.toContain("Paste in the terminal");
  expect(titlesOn("darwin")).toContain("Command menu");
});
