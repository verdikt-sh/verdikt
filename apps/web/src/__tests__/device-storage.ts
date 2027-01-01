import type {
  DeviceStorageChoices,
  DeviceStorageOverview,
  ScopeSettings,
  SendKind,
  SendRule,
  StoredItem,
  StoredItemRef,
  StoredItemsInput,
  StoredItemsPage,
  StoredSize,
} from "@repo/sdk";

import type { FakeHostOverrides } from "~/__tests__/fake-host";
import { withStorageChange } from "~/features/settings/lib/storage-change";

type StorageProcedures = NonNullable<FakeHostOverrides["deviceStorage"]>;

export type FakeStorage = {
  choices: DeviceStorageChoices;
  overview: DeviceStorageOverview;
  items: readonly StoredItem[];
};

type KindRead = DeviceStorageOverview["kinds"][number];

const SENT_BY_DEFAULT: Record<SendKind, boolean> = {
  documents: true,
  costs: true,
  conversations: true,
  side: false,
  usage: true,
  frictions: true,
  load: false,
};

const SEND_KINDS = [
  "documents",
  "costs",
  "conversations",
  "side",
  "usage",
  "frictions",
  "load",
] as const satisfies readonly SendKind[];

const FAMILIES: Record<KindRead["kind"], KindRead["family"]> = {
  "ignored-files": "tasks",
  worktrees: "tasks",
  "run-code": "tasks",
  conversations: "tasks",
  "archived-documents": "tasks",
  "uncommitted-files": "tasks",
  "member-documents": "members",
  "member-rows": "members",
  "session-events": "history",
  scripts: "history",
  costs: "history",
  load: "history",
  usage: "history",
  backups: "app",
  caches: "app",
  database: "app",
  accounts: "app",
  logs: "app",
};

const DEVICE_KINDS: readonly KindRead["kind"][] = [
  "ignored-files",
  "worktrees",
  "run-code",
  "conversations",
  "archived-documents",
  "uncommitted-files",
  "member-documents",
  "member-rows",
  "session-events",
  "scripts",
  "costs",
  "load",
  "usage",
  "backups",
  "caches",
  "database",
  "accounts",
  "logs",
];

export function storedItem(over: Partial<StoredItem> = {}): StoredItem {
  return {
    kind: "conversations",
    id: "one",
    name: "Plan the limiter",
    bytes: 1_000_000,
    taskId: "task",
    taskTitle: "Add rate limiting",
    person: "You",
    repository: "platform",
    organisationId: null,
    isPersonal: false,
    archivedAt: null,
    lastUsedAt: null,
    where: "device",
    comesBack: "no",
    isKept: false,
    pins: [],
    isHeldOpen: false,
    leavesAt: null,
    ...over,
  };
}

export function scopeSettings(
  scope: string,
  {
    rules = {},
    ...over
  }: Partial<ScopeSettings> & {
    rules?: Partial<Record<SendKind, SendRule>>;
  } = {},
): ScopeSettings {
  return {
    scope,
    chosenKeep: [],
    chosenSend: [],
    keep: {
      "run-code": null,
      "uncommitted-files": null,
      conversations: null,
      "archived-documents": null,
      "session-events": null,
      load: 90,
      backups: 3,
      ahead: "small",
      documentDays: 7,
      onArchive: 0,
    },
    sends: SEND_KINDS.map((kind) => {
      const rule = rules[kind] ?? "choice";
      if (scope === "personal") {
        return {
          kind,
          sends: false,
          rule,
          decidedBy: "personal",
          isFull: false,
        };
      }
      return rule === "choice"
        ? {
            kind,
            sends: SENT_BY_DEFAULT[kind],
            rule,
            decidedBy: "default",
            isFull: false,
          }
        : {
            kind,
            sends: rule === "required",
            rule,
            decidedBy: "rule",
            isFull: false,
          };
    }),
    serverKeeps: null,
    isServerKeepsUnread: false,
    ...over,
  };
}

export function storageChoices(
  organisations: readonly ScopeSettings[] = [],
  over: Partial<DeviceStorageChoices> = {},
): DeviceStorageChoices {
  return {
    isReadable: true,
    maxBytes: 20_000_000_000,
    atLimit: "make-room",
    removeAgentFiles: false,
    loadOnHover: true,
    exceptions: [],
    customRules: [],
    pinned: [],
    scopes: [
      scopeSettings("default"),
      ...organisations,
      scopeSettings("personal"),
    ],
    ...over,
  };
}

function kindRead(kind: KindRead["kind"], over: Partial<KindRead>): KindRead {
  return {
    kind,
    family: FAMILIES[kind],
    size: { bytes: 0, count: 0, byScope: [] },
    measuredAt: new Date().toISOString(),
    isUnread: false,
    canRemove: kind !== "database" && kind !== "accounts",
    ...over,
  };
}

export function storageOverview(
  sizes: Partial<Record<KindRead["kind"], number | Partial<KindRead>>> = {},
  agents: DeviceStorageOverview["agents"] = [],
): DeviceStorageOverview {
  const kinds = DEVICE_KINDS.map((kind) => {
    const asked = sizes[kind] ?? 0;
    return kindRead(
      kind,
      typeof asked === "number"
        ? { size: { bytes: asked, count: 1, byScope: [] } }
        : asked,
    );
  });
  return {
    kinds,
    agents,
    totalBytes: kinds.reduce((sum, { size }) => sum + (size?.bytes ?? 0), 0),
    isMeasuring: false,
    isLimitStuck: false,
    isLimitReached: false,
  };
}

function groupOf(
  item: StoredItem,
  groupBy: StoredItemsInput["groupBy"],
): { key: string; name: string | null } {
  switch (groupBy) {
    case "none":
      return { key: "", name: null };
    case "kind":
      return { key: item.kind, name: item.kind };
    case "task":
      return { key: item.taskId ?? "", name: item.taskTitle };
    case "person":
      return { key: item.person ?? "", name: item.person };
    case "repository":
      return { key: item.repository ?? "", name: item.repository };
    case "organisation":
      return {
        key: item.isPersonal ? "personal" : (item.organisationId ?? ""),
        name: null,
      };
    default:
      return groupBy satisfies never;
  }
}

function isAsked(
  item: StoredItem,
  { kinds, scope, where, search, searchKinds }: StoredItemsInput,
): boolean {
  const isIn =
    scope === "default" ||
    (scope === "personal" ? item.isPersonal : item.organisationId === scope);
  const isAt =
    where === null ||
    (where === "here" ? item.where !== "server" : item.where === where);
  const isNamed =
    searchKinds.includes(item.kind) ||
    [item.name, item.taskTitle, item.person, item.repository].some(
      (text) => text?.toLowerCase().includes(search.toLowerCase()) === true,
    );
  return (
    isIn && isAt && isNamed && (kinds.length === 0 || kinds.includes(item.kind))
  );
}

function sizeOf(items: readonly StoredItem[]): StoredSize {
  return {
    bytes: items.reduce((sum, { bytes }) => sum + bytes, 0),
    count: items.length,
  };
}

export function storedItemsPage(
  items: readonly StoredItem[],
  asked: StoredItemsInput,
): StoredItemsPage {
  const found = items.filter((item) => isAsked(item, asked));
  const held = [
    ...Map.groupBy(found, (item) => groupOf(item, asked.groupBy).key),
  ]
    .map(([key, group]) => ({
      key,
      name: group.map((item) => groupOf(item, asked.groupBy).name)[0] ?? null,
      items: group.toSorted((one, other) =>
        asked.sort === "used"
          ? (one.lastUsedAt ?? "").localeCompare(other.lastUsedAt ?? "")
          : other.bytes - one.bytes,
      ),
      ...sizeOf(group),
    }))
    .toSorted((one, other) => other.bytes - one.bytes);
  const start = Number(asked.cursor?.split(":")[1] ?? 0);
  const end = start + asked.limit;
  return {
    items: held.flatMap((group) => group.items).slice(start, end),
    groups: held.map(({ key, name, bytes, count }) => ({
      key,
      name,
      bytes,
      count,
    })),
    total: sizeOf(found),
    unread: [],
    next: end < found.length ? `1:${String(end)}` : null,
  };
}

function pinsHolding({ kind, id, taskId }: StoredItem): StoredItemRef[] {
  const own: StoredItemRef = { kind, id };
  if (taskId !== null && kind === "member-documents") {
    return [own, { kind, id: `task:${taskId}` }];
  }
  return taskId !== null && kind === "ignored-files"
    ? [own, { kind, id: taskId }, { kind: "worktrees", id: taskId }]
    : [own];
}

function withPins(
  item: StoredItem,
  { pinned }: DeviceStorageChoices,
): StoredItem {
  const pins = pinsHolding(item).filter(({ kind, id }) =>
    pinned.some((pin) => pin.kind === kind && pin.id === id),
  );
  return { ...item, pins, isKept: item.isKept || pins.length > 0 };
}

export function fakeStorage(
  storage: FakeStorage,
  overrides: StorageProcedures = {},
): StorageProcedures {
  const among = (refs: readonly StoredItemRef[]): StoredItem[] =>
    storage.items.filter((item) =>
      refs.some(({ kind, id }) => kind === item.kind && id === item.id),
    );
  const replace = (
    moved: readonly StoredItem[],
    place: (item: StoredItem) => StoredItem[],
  ): StoredSize => {
    storage.items = storage.items.flatMap((item) =>
      moved.includes(item) ? place(item) : [item],
    );
    return sizeOf(moved);
  };
  return {
    overview: () => Promise.resolve(storage.overview),
    measure: () => Promise.resolve(null),
    choices: () => Promise.resolve(storage.choices),
    changeChoices: ({ change }) => {
      storage.choices = withStorageChange(storage.choices, change);
      return Promise.resolve(null);
    },
    items: (asked) =>
      Promise.resolve(
        storedItemsPage(
          storage.items.map((item) => withPins(item, storage.choices)),
          asked,
        ),
      ),
    removeItems: ({ items }) =>
      Promise.resolve(
        replace(among(items), (item) =>
          item.where === "both" ? [{ ...item, where: "server" }] : [],
        ),
      ),
    bringBack: ({ items }) =>
      Promise.resolve({
        ...replace(among(items), (item) => [{ ...item, where: "both" }]),
        missing: [],
        stayed: [],
      }),
    pendingRemovals: () => Promise.resolve({ removals: [] }),
    moves: () => Promise.resolve({ moves: [] }),
    freeUpGroups: () => Promise.resolve({ groups: [] }),
    sendRules: () =>
      Promise.resolve({ rules: [], revision: 1, isOffered: true }),
    previewCustomRules: ({ rules }) =>
      Promise.resolve({
        previews: rules.map(({ pattern, scope }) => ({
          pattern,
          scope,
          bytes: 0,
          count: 0,
          matches: [],
          notIgnored: 0,
        })),
      }),
    ...overrides,
  };
}
