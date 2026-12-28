import type { Message } from "~/lib/page-messages";

export type InsightsCode =
  | "INSIGHTS.PAUSED"
  | "INSIGHTS.NOT_LOADED"
  | "INSIGHTS.SERVER_TOO_OLD"
  | "INSIGHTS.UNREACHABLE"
  | "INSIGHTS.NOT_ALLOWED";

export const INSIGHTS_MESSAGES = {
  "INSIGHTS.PAUSED": { text: "Insights are paused" },
  "INSIGHTS.NOT_LOADED": {
    text: "Insights could not be loaded.",
    detail: "Something went wrong on the way. Your work is not affected.",
    action: "Retry",
  },
  "INSIGHTS.SERVER_TOO_OLD": { text: "This server has no Insights yet" },
  "INSIGHTS.UNREACHABLE": {
    text: "Insights come from the server. They show up here when it is back.",
  },
  "INSIGHTS.NOT_ALLOWED": {
    text: "Owners and admins only",
    detail:
      "Insights show what every member of the organization does. Ask an owner or an admin for what you need.",
  },
} as const satisfies Record<InsightsCode, Message>;
