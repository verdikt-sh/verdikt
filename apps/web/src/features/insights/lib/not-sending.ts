import type { OrganisationSendRules, SendCoverage, SendKind } from "@repo/sdk";

import { formatCount, formatNames } from "~/lib/format";
import type { InsightsTab } from "~/lib/insights-search";
import { ruleOf, sentKindName } from "~/lib/sent-kinds";

type NotSendingAsk = {
  tab: InsightsTab;
  organisation: string;
  rules: OrganisationSendRules["rules"];
  members: SendCoverage["members"];
};

const KINDS: Record<InsightsTab, readonly SendKind[]> = {
  costs: ["costs"],
  overview: ["usage", "frictions", "conversations"],
  skills: ["usage"],
  frictions: ["frictions"],
  conversations: ["conversations"],
  comments: [],
  load: ["load"],
  storage: [],
};

export function readsWhoSends(tab: InsightsTab): boolean {
  return KINDS[tab].length > 0;
}

function countText(count: number, name: string): string {
  return count === 1
    ? `1 member does not send ${name}`
    : `${formatCount(count)} members do not send ${name}`;
}

export function notSendingText({
  tab,
  organisation,
  rules,
  members,
}: NotSendingAsk): string | null {
  const refused = KINDS[tab].filter((kind) => ruleOf(rules, kind) === "never");
  const left = KINDS[tab].flatMap((kind) => {
    const count = members.filter(({ kinds }) =>
      kinds.some((one) => one.kind === kind && one.coverage === "does-not"),
    ).length;
    return refused.includes(kind) || count === 0
      ? []
      : [countText(count, sentKindName(kind).toLowerCase())];
  });
  const sentences = [
    ...(refused.length === 0
      ? []
      : [
          `${organisation} does not accept ${formatNames(
            refused.map((kind) => sentKindName(kind).toLowerCase()),
          )}`,
        ]),
    ...(left.length === 0 ? [] : [formatNames(left)]),
  ];
  return sentences.length === 0 ? null : `${sentences.join(". ")}.`;
}
