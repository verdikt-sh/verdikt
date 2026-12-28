import type { ServerConnection } from "@repo/sdk";

import { INSIGHTS_TABS, type InsightsTab } from "~/lib/insights-search";

type Reader = Pick<ServerConnection, "account" | "membersReadInsights">;

const COSTS_ALONE: readonly InsightsTab[] = ["costs"];

const OWN_TABS = INSIGHTS_TABS.filter((tab) => tab !== "storage");

export function readsEveryone({ account }: Pick<Reader, "account">): boolean {
  return account.role === "owner" || account.role === "admin";
}

export function insightsTabsOf(reader: Reader): readonly InsightsTab[] {
  if (readsEveryone(reader)) {
    return INSIGHTS_TABS;
  }
  return reader.membersReadInsights === false ? COSTS_ALONE : OWN_TABS;
}
