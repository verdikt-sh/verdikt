import { expect, it } from "vitest";

import { insightsTabsOf } from "~/lib/insights-access";
import { INSIGHTS_TABS } from "~/lib/insights-search";

const ALL_BUT_STORAGE = INSIGHTS_TABS.filter((tab) => tab !== "storage");

it.each([
  { role: "owner", membersReadInsights: false, tabs: INSIGHTS_TABS },
  { role: "admin", membersReadInsights: true, tabs: INSIGHTS_TABS },
  { role: "member", membersReadInsights: true, tabs: ALL_BUT_STORAGE },
  { role: "member", membersReadInsights: null, tabs: ALL_BUT_STORAGE },
  { role: "member", membersReadInsights: false, tabs: ["costs"] },
] as const)(
  "opens to $role the tabs $tabs when the server says $membersReadInsights to a member's own part",
  ({ role, membersReadInsights, tabs }) => {
    const account = { email: "alex@northwind.dev", role, name: null };

    expect(insightsTabsOf({ account, membersReadInsights })).toEqual(tabs);
  },
);
