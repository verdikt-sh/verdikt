import { bytesText } from "@repo/host/command/amounts";
import type { OutputAt } from "@repo/host/command/command-plan";
import { details, table } from "@repo/host/command/command-text";

interface Sized {
  readonly bytes: number;
  readonly count: number;
}

type Choices = OutputAt<"deviceStorage.choices">;
type Coverage = OutputAt<"deviceStorage.sendCoverage">;

const SIZE_COLUMNS = [
  { head: "size", cell: ({ bytes }: Sized) => bytesText(bytes) },
  { head: "count", cell: ({ count }: Sized) => count },
];

const NOT_BACK: Record<
  OutputAt<"deviceStorage.bringBack">["stayed"][number]["reason"],
  string
> = {
  gone: "its server no longer has it",
  damaged: "its server gives a damaged copy",
  open: "it is in use on this device",
  outdated: "Verdikt or its server must be updated first",
  unreachable: "its server cannot be reached: check that it answers",
  "signed-out": "you are signed out of its organization: sign in first",
  failed: "something went wrong: try again",
};

function whole(parts: readonly string[]): string {
  return parts.join("\n\n");
}

function sizeText(bytes: number | null): string {
  return bytes === null ? "not measured yet" : bytesText(bytes);
}

function limitText(value: number | string | null): string {
  return value === null ? "forever" : String(value);
}

function yesText(isYes: boolean): string {
  return isYes ? "yes" : "no";
}

export function storageListText({
  kinds,
  agents,
  totalBytes,
  isMeasuring,
  isLimitReached,
  isLimitStuck,
}: OutputAt<"deviceStorage.overview">): string {
  return whole([
    `${bytesText(totalBytes)} in all${isMeasuring ? ", still measuring" : ""}.`,
    ...(isLimitReached
      ? [
          "The storage limit is reached: members' documents open but are not kept.",
        ]
      : []),
    ...(isLimitStuck
      ? [
          "Over the storage limit: what is left exists only on this device or is in use, so nothing more is removed by itself.",
        ]
      : []),
    table(kinds, {
      none: "Nothing is measured yet.",
      columns: [
        { head: "kind", cell: ({ kind }) => kind },
        { head: "size", cell: ({ size }) => sizeText(size?.bytes ?? null) },
        { head: "count", cell: ({ size }) => size?.count ?? null },
        {
          head: "measured",
          cell: ({ measuredAt, isUnread }) =>
            isUnread ? "could not be read" : measuredAt,
        },
      ],
    }),
    ...(agents.length === 0
      ? []
      : [
          table(agents, {
            none: "",
            columns: [
              { head: "kept by your agents", cell: ({ agent }) => agent },
              { head: "size", cell: ({ bytes }) => sizeText(bytes) },
              { head: "folder", cell: ({ path }) => path },
            ],
          }),
        ]),
  ]);
}

export function storedItemsText({
  items,
  total,
  unread,
  next,
}: OutputAt<"deviceStorage.items">): string {
  return whole([
    table(items, {
      none: "Nothing is kept.",
      columns: [
        { head: "id", cell: ({ id }) => id, whole: true },
        { head: "kind", cell: ({ kind }) => kind },
        { head: "name", cell: ({ name }) => name },
        { head: "size", cell: ({ bytes }) => bytesText(bytes) },
        { head: "task", cell: ({ taskTitle }) => taskTitle },
        { head: "pinned", cell: ({ isKept }) => yesText(isKept) },
        { head: "leaves", cell: ({ leavesAt }) => leavesAt },
      ],
    }),
    `${String(total.count)} in all, ${bytesText(total.bytes)}.`,
    ...(unread.length === 0
      ? []
      : [`Could not be read: ${unread.join(", ")}.`]),
    ...(next === null ? [] : [`Next page: --from ${next}`]),
  ]);
}

export function storageSettingsText(
  { isReadable, scopes, ...device }: Choices,
  nameOf: (scope: string) => string,
): string {
  return whole([
    ...(isReadable
      ? []
      : ["The settings cannot be read: nothing is removed by a rule."]),
    details([
      [
        "maxBytes",
        device.maxBytes === null ? "none" : bytesText(device.maxBytes),
      ],
      ["atLimit", device.atLimit],
      ["removeAgentFiles", device.removeAgentFiles],
      ["loadOnHover", device.loadOnHover],
      ["your own rules", device.customRules.length],
      ["exceptions", device.exceptions.length],
      ["pinned", device.pinned.length],
    ]),
    ...scopes.map(
      ({ scope, keep, sends }) =>
        `${nameOf(scope)}\n${details([
          ...Object.entries(keep).map(
            ([name, value]) => [name, limitText(value)] as const,
          ),
          ...sends.map(
            ({ kind, sends: isSent, rule }) =>
              [`send-${kind}`, `${yesText(isSent)} (${rule})`] as const,
          ),
        ])}`,
    ),
  ]);
}

export function pendingRemovalsText({
  removals,
}: OutputAt<"deviceStorage.pendingRemovals">): string {
  return table(removals, {
    none: "No removal waits.",
    columns: [
      { head: "id", cell: ({ id }) => id, whole: true },
      { head: "kind", cell: ({ kind }) => kind },
      ...SIZE_COLUMNS,
      { head: "leaves", cell: ({ leavesAt }) => leavesAt },
    ],
  });
}

export function movesText({ moves }: OutputAt<"deviceStorage.moves">): string {
  return table(moves, {
    none: "Nothing moves to a server.",
    columns: [
      { head: "id", cell: ({ id }) => id, whole: true },
      { head: "kind", cell: ({ kind }) => kind },
      { head: "name", cell: ({ name }) => name },
      { head: "size", cell: ({ bytes }) => bytesText(bytes) },
      { head: "state", cell: ({ state }) => state },
      { head: "why", cell: ({ reason }) => reason },
      { head: "leaves", cell: ({ leavesAt }) => leavesAt },
    ],
  });
}

export function broughtBackText({
  count,
  bytes,
  missing,
  stayed,
}: OutputAt<"deviceStorage.bringBack">): string {
  return whole([
    `${String(count)} brought back, ${bytesText(bytes)}.`,
    ...(missing.length === 0
      ? []
      : [`Its server no longer has: ${missing.join(", ")}.`]),
    ...(stayed.length === 0
      ? []
      : [
          table(stayed, {
            none: "",
            columns: [
              { head: "not back", cell: ({ ref }) => ref.id, whole: true },
              { head: "why", cell: ({ reason }) => NOT_BACK[reason] },
            ],
          }),
        ]),
  ]);
}

export function sendRulesText({
  rules,
}: OutputAt<"deviceStorage.sendRules">): string {
  return table(rules, {
    none: "No rule.",
    columns: [
      { head: "kind", cell: ({ kind }) => kind },
      { head: "rule", cell: ({ rule }) => rule },
      { head: "server full", cell: ({ isFull }) => yesText(isFull) },
      { head: "waiting", cell: ({ held }) => held?.count ?? null },
    ],
  });
}

export function sendCoverageText({ members }: Coverage): string {
  return table(
    members.flatMap(({ memberId, name, kinds }) =>
      kinds.map(({ kind, coverage }) => ({
        member: name ?? memberId,
        kind,
        coverage,
      })),
    ),
    {
      none: "No member.",
      columns: [
        { head: "member", cell: ({ member }) => member },
        { head: "kind", cell: ({ kind }) => kind },
        { head: "sends it", cell: ({ coverage }) => coverage },
      ],
    },
  );
}
