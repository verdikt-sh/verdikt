import { expect, it } from "vitest";

import {
  searchableSettings,
  settingsMatching,
} from "~/features/settings/lib/settings-search";

const SETTINGS = searchableSettings({
  platform: "darwin",
  organisations: [{ orgId: "org-1", name: "Northwind" }],
  severalAccounts: true,
  absent: [],
});

function titles(query: string): string[] {
  return settingsMatching(SETTINGS, query).map(({ title }) => title);
}

it.each([
  ["sound", "Play a sound"],
  ["comments", "Comments"],
  ["effort", "Default effort"],
  ["version", "Updates"],
  ["bug agent", "Who writes the issue"],
  ["new task", "New task"],
  ["theme", "Light theme"],
  ["nord", "Dark theme"],
  ["default editor", "Open in"],
  ["invite", "Organization"],
  ["northwind", "Organization"],
  ["join", "Organizations"],
  ["sync", "Organization"],
  ["licence", "General"],
])("finds %s as %s first", (query, title) => {
  expect(titles(query)[0]).toBe(title);
});

it("puts a title that matches before a setting that only means the same", () => {
  const found = titles("effort");

  expect(found[0]).toBe("Default effort");
  expect(found).toContain("Agents");
});

it.each(["claude", "codex", "grok"])(
  "finds the settings of each agent by the name %s",
  (agent) => {
    expect(titles(agent)).toEqual(
      expect.arrayContaining([
        "Default effort",
        "Who writes the issue",
        "Agents on this device",
      ]),
    );
  },
);

it("leaves out what only an organization can tell when there is none", () => {
  const alone = searchableSettings({
    platform: "darwin",
    organisations: [],
    severalAccounts: false,
    absent: [],
  }).map(({ title }) => title);

  expect(alone).toContain("Needs you");
  expect(alone).not.toContain("Comments");
  expect(alone).not.toContain("Storage almost full");
});

it("finds the account of each space only when there are several accounts", () => {
  expect(titles("claude accounts")[0]).toBe("Agent accounts");
  expect(titles("account of each space")[0]).toBe("Account of each space");
  expect(
    searchableSettings({
      platform: "darwin",
      organisations: [{ orgId: "org-1", name: "Northwind" }],
      severalAccounts: false,
      absent: [],
    }).map(({ title }) => title),
  ).not.toContain("Account of each space");
});

it("finds the secrets of every space, each linked to its own page", () => {
  const secrets = settingsMatching(SETTINGS, "secrets").filter(
    ({ title }) => title === "Secrets",
  );

  expect(secrets.map(({ page, link }) => ({ page, link }))).toEqual(
    expect.arrayContaining([
      { page: "All organizations", link: { to: "/settings/common/secrets" } },
      { page: "Personal", link: { to: "/settings/personal/secrets" } },
      {
        page: "Northwind",
        link: {
          to: "/settings/organizations/$orgId/secrets",
          params: { orgId: "org-1" },
        },
      },
    ]),
  );
});

it("links an organisation's page to its own address, under the organisation's name", () => {
  const [northwind] = settingsMatching(SETTINGS, "northwind");

  expect(northwind?.title).toBe("Organization");
  expect(northwind?.page).toBe("Northwind");
  expect(northwind?.link).toEqual({
    to: "/settings/organizations/$orgId",
    params: { orgId: "org-1" },
  });
});

it("finds nothing for what no setting is about", () => {
  expect(titles("zzgl")).toEqual([]);
});

function titlesOn(platform: string): string[] {
  return searchableSettings({
    platform,
    organisations: [{ orgId: "org-1", name: "Northwind" }],
    severalAccounts: true,
    absent: [],
  }).map(({ title }) => title);
}

it("leaves out the shortcuts the platform does not have", () => {
  expect(titlesOn("linux")).toContain("Paste in the terminal");
  expect(titlesOn("darwin")).not.toContain("Paste in the terminal");
  expect(titlesOn("darwin")).toContain("Command menu");
});

it("leaves out a setting its page does not show", () => {
  const scope = {
    platform: "darwin",
    organisations: [{ orgId: "org-1", name: "Northwind" }],
    severalAccounts: true,
  };
  const all = searchableSettings({ ...scope, absent: [] });
  const writer = all.find(({ title }) => title === "Who writes the issue");

  expect(writer).toBeDefined();
  expect(
    searchableSettings({ ...scope, absent: [writer?.id ?? ""] }),
  ).not.toContain(writer);
});
