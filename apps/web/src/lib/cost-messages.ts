import type { NotKnownReason } from "@repo/sdk";

import type { Message } from "~/lib/page-messages";

export type CostCode =
  | `COST.${NotKnownReason}`
  | "COST.ESTIMATED"
  | "COST.NOT_LOADED";

export const COST_MESSAGES = {
  "COST.ESTIMATED": {
    text: "What this work would cost through the API, at public prices. Some agents only count a whole turn: when long prompts cost more, that part is estimated from the average prompt of the turn. With a subscription, you pay your subscription instead.",
  },
  "COST.NOT_LOADED": {
    text: "The costs could not be read.",
    action: "Retry",
  },
  "COST.file-gone": {
    text: "Its conversation was deleted before Verdikt could read it.",
  },
  "COST.only-on-server": {
    text: "Its conversation is only on the server. Its cost is counted once it comes back.",
  },
  "COST.read-failed": {
    text: "Verdikt could not read this session yet. It keeps trying.",
  },
  "COST.format-unknown": {
    text: "Verdikt can't read this version of {agent} yet. An update will count it.",
  },
  "COST.history-off": {
    text: "{agent} is set to keep no conversations on this device.",
  },
  "COST.agent-reports-nothing": {
    text: "This agent doesn't say how many tokens it uses.",
  },
  "COST.no-price": {
    text: "No public price for {model}, so its cost is missing from the total. Its tokens are saved.",
  },
} as const satisfies Record<CostCode, Message>;
