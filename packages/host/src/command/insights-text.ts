import { bytesText } from "@repo/host/command/amounts";
import type { OutputAt } from "@repo/host/command/command-plan";
import { details, table } from "@repo/host/command/command-text";

interface Load {
  readonly cpuMedian: number;
  readonly cpuPeak: number;
  readonly memoryPeak: number;
}

const LOAD_COLUMNS = [
  { head: "cpu", cell: ({ cpuMedian }: Load) => `${String(cpuMedian)} %` },
  { head: "cpu peak", cell: ({ cpuPeak }: Load) => `${String(cpuPeak)} %` },
  {
    head: "memory peak",
    cell: ({ memoryPeak }: Load) => bytesText(memoryPeak),
  },
];

function whole(parts: readonly string[]): string {
  return parts.join("\n\n");
}

function tile({ current, previous }: { current: number; previous: number }) {
  return `${String(current)} (${String(previous)} before)`;
}

export function filtersText({
  members,
  repos,
}: OutputAt<"insights.filters">): string {
  return whole([
    table(members, {
      none: "No member.",
      columns: [{ head: "member", cell: ({ name }) => name }],
    }),
    table(repos, {
      none: "No repo.",
      columns: [{ head: "repo", cell: (repo) => repo }],
    }),
  ]);
}

export function frictionsText({
  total,
  rows,
}: OutputAt<"insights.frictions">): string {
  return whole([
    `${String(total)} ${total === 1 ? "friction" : "frictions"}.`,
    ...(rows.length === 0
      ? []
      : [
          rows
            .map(
              ({ sentence, memberName, repo, taskTitle, at }) =>
                `- ${sentence}\n  ${[memberName ?? "someone", repo, taskTitle, at].filter((part) => part !== null).join(", ")}`,
            )
            .join("\n"),
        ]),
  ]);
}

export function conversationsText({
  conversations,
  tasks,
  storedBytes,
  averageBytes,
  byMember,
  byRepo,
}: OutputAt<"insights.conversations">): string {
  const counted = [
    {
      head: "conversations",
      cell: (row: { conversations: number }) => row.conversations,
    },
    { head: "tasks", cell: (row: { tasks: number }) => row.tasks },
    { head: "size", cell: (row: { bytes: number }) => bytesText(row.bytes) },
  ];
  return whole([
    details([
      ["conversations", conversations],
      ["tasks", tasks],
      ["stored", bytesText(storedBytes)],
      ["average", bytesText(averageBytes)],
    ]),
    table(byMember, {
      none: "No member.",
      columns: [{ head: "member", cell: ({ name }) => name }, ...counted],
    }),
    table(byRepo, {
      none: "No repo.",
      columns: [{ head: "repo", cell: ({ repo }) => repo }, ...counted],
    }),
  ]);
}

export function commentsText(read: OutputAt<"insights.comments">): string {
  return whole([
    details([
      [
        "threads",
        tile({ current: read.threads, previous: read.previousThreads }),
      ],
      ["comments", read.comments],
      ["open", read.open],
      ["documents", read.documents],
    ]),
    table(read.byMember, {
      none: "No member.",
      columns: [
        { head: "member", cell: ({ name }) => name },
        { head: "threads", cell: ({ threads }) => threads },
        { head: "comments", cell: ({ comments }) => comments },
      ],
    }),
    table(read.byDocument, {
      none: "No document.",
      columns: [
        { head: "document", cell: ({ path }) => path },
        { head: "task", cell: ({ taskTitle }) => taskTitle },
        { head: "threads", cell: ({ threads }) => threads },
        { head: "open", cell: ({ open }) => open },
      ],
    }),
  ]);
}

export function skillsText({
  skills,
  flows,
}: OutputAt<"insights.skills">): string {
  return whole([
    table(skills, {
      none: "No skill was used.",
      columns: [
        { head: "skill", cell: ({ skill }) => skill },
        { head: "level", cell: ({ level }) => level },
        { head: "uses", cell: ({ uses }) => uses },
        { head: "members", cell: ({ members }) => members },
        { head: "by person", cell: ({ byPerson }) => byPerson },
        { head: "by flow", cell: ({ byFlow }) => byFlow },
        { head: "by agent", cell: ({ byAgent }) => byAgent },
      ],
    }),
    table(flows, {
      none: "No flow was started.",
      columns: [
        { head: "flow", cell: ({ flow }) => flow },
        { head: "starts", cell: ({ starts }) => starts },
        { head: "members", cell: ({ members }) => members },
        { head: "reached the end", cell: ({ reachedLast }) => reachedLast },
      ],
    }),
  ]);
}

export function overviewText({
  tiles,
  topSkills,
  latestFrictions,
  stored,
}: OutputAt<"insights.overview">): string {
  return whole([
    details([
      ["skill uses", tile(tiles.skillUses)],
      ["flow starts", tile(tiles.flowStarts)],
      ["frictions", tile(tiles.frictions)],
      ["conversations", tile(tiles.conversations)],
      ["comments", tile(tiles.comments)],
      ...(stored === null
        ? []
        : [["stored", bytesText(stored.bytes)] as const]),
    ]),
    table(topSkills, {
      none: "No skill was used.",
      columns: [
        { head: "skill", cell: ({ skill }) => skill },
        { head: "uses", cell: ({ uses }) => uses },
      ],
    }),
    ...(latestFrictions.length === 0
      ? []
      : [
          `Latest frictions:\n${latestFrictions.map(({ sentence }) => `- ${sentence}`).join("\n")}`,
        ]),
  ]);
}

export function loadText(read: OutputAt<"insights.load">): string {
  return whole(
    [
      table(read.tasks, {
        none: "No load was shared.",
        columns: [
          { head: "task", cell: ({ title }) => title },
          { head: "repo", cell: ({ repo }) => repo },
          ...LOAD_COLUMNS,
        ],
      }),
      table(read.repos, {
        none: "",
        columns: [{ head: "repo", cell: ({ repo }) => repo }, ...LOAD_COLUMNS],
      }),
      table(read.byVersion, {
        none: "",
        columns: [
          { head: "version", cell: ({ version }) => version },
          { head: "hours", cell: ({ hours }) => hours },
          ...LOAD_COLUMNS,
        ],
      }),
      table(read.sharing, {
        none: "No member.",
        columns: [
          { head: "member", cell: ({ name }) => name },
          { head: "shares", cell: ({ state }) => state },
          { head: "last hour", cell: ({ lastHour }) => lastHour },
        ],
      }),
    ].filter((part) => part !== ""),
  );
}

export function storageText({
  total,
  disk,
  perMonth,
  kinds,
}: OutputAt<"insights.storage">): string {
  return whole([
    details([
      ["stored", bytesText(total)],
      ["disk free", disk === null ? null : bytesText(disk.free)],
      ["disk size", disk === null ? null : bytesText(disk.total)],
      [
        "grows by month",
        perMonth === null || perMonth < 0 ? null : bytesText(perMonth),
      ],
    ]),
    table(kinds, {
      none: "Nothing is stored.",
      columns: [
        { head: "kind", cell: ({ kind }) => kind },
        { head: "size", cell: ({ bytes }) => bytesText(bytes) },
        { head: "count", cell: ({ count }) => count },
        { head: "kept", cell: ({ policy }) => policy.keep },
        {
          head: "days",
          cell: ({ policy }) => policy.maxAgeDays ?? "forever",
        },
        {
          head: "limit",
          cell: ({ policy }) =>
            policy.maxBytes === null ? "none" : bytesText(policy.maxBytes),
        },
        { head: "running out", cell: ({ runningOut }) => runningOut },
      ],
    }),
  ]);
}

const SHARE_COLUMNS = [
  { head: "size", cell: ({ bytes }: { bytes: number }) => bytesText(bytes) },
  { head: "count", cell: ({ count }: { count: number }) => count },
];

export function storageBreakdownText({
  byMember,
  byRepo,
  byTaskState,
}: OutputAt<"insights.storageBreakdown">): string {
  return whole([
    table(byMember, {
      none: "No member stores anything.",
      columns: [
        {
          head: "member",
          cell: ({ name, memberId }) => name ?? memberId ?? "members who left",
        },
        ...SHARE_COLUMNS,
      ],
    }),
    table(byRepo, {
      none: "No repo stores anything.",
      columns: [
        { head: "repo", cell: ({ repo }) => repo ?? "no repo" },
        ...SHARE_COLUMNS,
      ],
    }),
    table(byTaskState, {
      none: "No task stores anything.",
      columns: [
        { head: "tasks", cell: ({ state }) => state },
        ...SHARE_COLUMNS,
      ],
    }),
  ]);
}
