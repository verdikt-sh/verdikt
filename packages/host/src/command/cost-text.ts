import { type Column, table } from "@repo/host/command/command-text";
import { groupSaid } from "@repo/host/command/cost-groups";
import type {
  Amount,
  CostChoices,
  CostReport,
  CostRow,
  NotKnownReason,
} from "@repo/sdk";

const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const HALF_A_CENT = 0.005;
const NONE = "none";

export const ESTIMATED =
  "Estimated at the public prices of the API: a subscription is not billed this way.";

const REASONS = {
  "agent-reports-nothing": "the agent does not say how many tokens it uses",
  "history-off": "the agent keeps no conversation on this device",
  "file-gone": "the conversation was deleted before it was read",
  "only-on-server":
    "the conversation is only on the server, and is counted once it comes back",
  "read-failed": "the conversation could not be read yet",
  "format-unknown": "this version of the agent cannot be read yet",
  "no-price": "the model has no public price",
} as const satisfies Record<NotKnownReason, string>;

export function usdText(usd: number | null): string {
  if (usd === null) {
    return "not known";
  }
  return usd > 0 && usd < HALF_A_CENT ? "<$0.01" : USD.format(usd);
}

export function notKnownText({ notKnown }: Pick<Amount, "notKnown">): string[] {
  const counts = new Map<NotKnownReason, number>();
  for (const { reason, sessions } of notKnown) {
    counts.set(reason, (counts.get(reason) ?? 0) + sessions);
  }
  return [...counts].map(
    ([reason, sessions]) =>
      `Not counted in ${String(sessions)} ${sessions === 1 ? "session" : "sessions"}: ${REASONS[reason]}.`,
  );
}

function columnsOf({ by, thenBy }: CostReport): Column<CostRow>[] {
  return [
    { head: groupSaid(by), cell: ({ name }) => name },
    { head: "cost", cell: ({ amount }) => usdText(amount.usd), whole: true },
    ...(thenBy === null
      ? []
      : [
          {
            head: `largest ${groupSaid(thenBy)}`,
            cell: ({ top }: CostRow) =>
              top === null ? null : `${top.name} ${usdText(top.usd)}`,
          },
        ]),
    { head: "detail", cell: ({ detail }) => detail, spare: true },
  ];
}

export function costReportText(report: CostReport): string {
  const { total, scope, serverTooOld, rows } = report;
  return [
    `Total ${usdText(total.usd)}, ${scope === "everyone" ? "for every member" : "for you"}.`,
    ...notKnownText(total),
    ...(serverTooOld
      ? ["The server of this organization is too old to share costs."]
      : []),
    ESTIMATED,
    "",
    table(rows, {
      none: "No cost over this period.",
      columns: columnsOf(report),
    }),
  ].join("\n");
}

export function costChoicesText({ dimensions }: CostChoices): string {
  return table(
    dimensions.flatMap(({ by, values }) =>
      values.map(({ key, name }) => ({ by, name: key === null ? NONE : name })),
    ),
    {
      none: "No cost over this period.",
      columns: [
        { head: "group", cell: ({ by }) => groupSaid(by), whole: true },
        { head: "value", cell: ({ name }) => name, whole: true },
      ],
    },
  );
}
