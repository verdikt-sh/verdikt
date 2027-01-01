import type {
  DeviceFamily,
  DeviceKind,
  StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type { MoveReason } from "@repo/core/modules/device-storage/domain/device-storage/move-reason.catalog";
import type { DeviceStorageChoices } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";

export type ComesBack = "server" | "rebuilt" | "no";

export type StoredWhere = "device" | "both" | "server";

export type StoredPlace = StoredWhere | "here";

export interface StoredSize {
  bytes: number;
  count: number;
}

export type NotBackReason =
  | "gone"
  | "damaged"
  | "open"
  | "outdated"
  | "unreachable"
  | "signed-out"
  | "failed";

export interface NotBroughtBack {
  ref: ItemRef;
  reason: NotBackReason;
}

export function sizeOf(items: readonly { bytes: number }[]): StoredSize {
  return {
    bytes: items.reduce((sum, { bytes }) => sum + bytes, 0),
    count: items.length,
  };
}

export interface BroughtBackItems extends StoredSize {
  missing: string[];
  stayed: NotBroughtBack[];
}

export interface ScopedSize extends StoredSize {
  scope: StorageScope;
}

export interface MeasuredSize extends StoredSize {
  byScope: ScopedSize[];
}

export interface StoredItem {
  kind: DeviceKind;
  id: string;
  name: string;
  bytes: number;
  taskId: string | null;
  taskTitle: string | null;
  person: string | null;
  repository: string | null;
  organisationId: string | null;
  isPersonal: boolean;
  archivedAt: number | null;
  lastOpenedAt: number | null;
  where: StoredWhere;
  comesBack: ComesBack;
  writtenAt: number | null;
  isWaiting: boolean;
  isHeldOpen: boolean;
}

export function lastUsedAtOf({
  lastOpenedAt,
  writtenAt,
}: Pick<StoredItem, "lastOpenedAt" | "writtenAt">): number | null {
  return lastOpenedAt ?? writtenAt;
}

export interface BrowsedItem extends StoredItem {
  isKept: boolean;
  leavesAt: number | null;
}

export interface ItemWithPins extends BrowsedItem {
  pins: readonly ItemRef[];
  lastUsedAt: number | null;
}

export type MayLeave = (id: string) => Promise<boolean>;

export interface ListAsked {
  refreshesBehind: boolean;
}

export interface DeviceStoredKind {
  readonly name: DeviceKind;
  readonly remove:
    | ((ids: readonly string[], mayLeave: MayLeave) => Promise<StoredSize>)
    | null;
  readonly leavingUnder:
    | ((choices: DeviceStorageChoices) => Promise<StoredItem[]>)
    | null;
  measure(): Promise<MeasuredSize>;
  list(asked?: ListAsked): Promise<(StoredItem | BrowsedItem)[]>;
}

export interface RoomLeft {
  bytes: number;
  measuredAt: number | null;
}

export interface ListedItem {
  id: string;
  name: string;
  bytes: number;
  taskId: string | null;
  taskTitle: string | null;
  person: string | null;
  repository: string | null;
  organisationId: string | null;
  lastOpenedAt: number | null;
  where: StoredWhere;
  comesBack: ComesBack;
  writtenAt: number | null;
  isHeldOpen: boolean;
}

export type NewListedItem = Pick<ListedItem, "id" | "name" | "bytes"> &
  Partial<ListedItem>;

export function listedItem(item: NewListedItem): ListedItem {
  return {
    taskId: null,
    taskTitle: null,
    person: null,
    repository: null,
    organisationId: null,
    lastOpenedAt: null,
    where: "device",
    comesBack: "no",
    writtenAt: null,
    isHeldOpen: false,
    ...item,
  };
}

export type IsFree = () => Promise<boolean>;

export type RemoveOne = (item: ListedItem, isFree: IsFree) => Promise<boolean>;

export interface ListedKind {
  readonly name: DeviceKind;
  readonly isSlow: boolean;
  readonly remove:
    | ((items: readonly ListedItem[]) => Promise<RemoveOne>)
    | null;
  items(): Promise<ListedItem[]>;
}

export interface StoredTask {
  id: string;
  title: string;
  repository: string | null;
  organisationId: string | null;
  isPersonal: boolean;
  archivedAt: number | null;
}

export interface RemovalHold {
  readonly kind: DeviceKind;
  held(ids: readonly string[]): Promise<ReadonlySet<string>>;
}

export interface LatestEventsSource {
  sharesBeyondLatest(): Promise<ReadonlyMap<string, number>>;
}

export interface AgentFolder {
  readonly agent: string;
  measure(): Promise<{ path: string; bytes: number }>;
}

export interface KindOverview {
  kind: DeviceKind;
  family: DeviceFamily;
  size: MeasuredSize | null;
  measuredAt: number | null;
  isUnread: boolean;
  canRemove: boolean;
}

export interface AgentFolderOverview {
  agent: string;
  path: string | null;
  bytes: number | null;
  measuredAt: number | null;
  isUnread: boolean;
}

export interface StorageOverview {
  kinds: KindOverview[];
  agents: AgentFolderOverview[];
  totalBytes: number;
  isMeasuring: boolean;
}

export type ItemSort = "size" | "name" | "archived" | "used";

export type ItemGrouping =
  | "none"
  | "kind"
  | "task"
  | "person"
  | "repository"
  | "organisation";

export interface ItemsAsked {
  kinds: readonly DeviceKind[];
  scope: StorageScope;
  where: StoredPlace | null;
  search: string;
  searchKinds: readonly DeviceKind[];
  sort: ItemSort;
  groupBy: ItemGrouping;
  cursor: string | null;
  limit: number;
}

export interface ItemGroup extends StoredSize {
  key: string;
  name: string | null;
}

export interface ItemsPage {
  items: ItemWithPins[];
  groups: ItemGroup[];
  total: StoredSize;
  unread: DeviceKind[];
  next: string | null;
}

export interface ItemRef {
  kind: DeviceKind;
  id: string;
}

export type MoveState = "stays" | "waits" | "moved";

export interface MoveStatus {
  kind: "conversations" | "archived-documents";
  id: string;
  name: string;
  bytes: number;
  taskId: string | null;
  taskTitle: string | null;
  organisationId: string | null;
  state: MoveState;
  reason: MoveReason | null;
  leavesAt: number | null;
}

export interface ServerKeepRule {
  kind: "conversations" | "documents";
  isKept: boolean;
  days: number | null;
  daysAfterArchive: number | null;
  maxBytes: number | null;
  hasTotalLimit: boolean;
  whenFull: "delete" | "stop";
  startsAt: number | null;
}

export interface KnownServerKeeps {
  rules: ServerKeepRule[] | null;
  isUnread: boolean;
}

export type ServerKeepsSource = (orgId: string) => KnownServerKeeps;

export interface MovePlace {
  id: string;
  taskId: string | null;
  name: string | null;
  bytes: number;
  where: "both" | "server";
  comesBack: "no" | "server";
  leavesAt: number | null;
}

export interface StayingShare extends StoredSize {
  reason: MoveReason;
}

export interface MovePreviewAsk {
  scope: StorageScope;
  choices: DeviceStorageChoices;
}

export interface MovePreview {
  moves: readonly string[];
  stays: readonly StayingShare[];
  hidesSecrets: boolean;
}

export interface OnlyThereAsk {
  orgId: string | null;
  taskId: string | null;
}

export type OnlyThereSource = (ask: OnlyThereAsk) => Promise<MoveStatus[]>;

export interface MoveSource {
  readonly kind: MoveStatus["kind"];
  statuses(): Promise<MoveStatus[]>;
  places(): Promise<MovePlace[]>;
  preview(ask: MovePreviewAsk): Promise<MovePreview>;
  bringBack(items: readonly ItemRef[]): Promise<BroughtBackItems>;
}

export interface PendingRemoval extends StoredSize {
  id: string;
  kind: DeviceKind;
  scope: StorageScope;
  askedAt: number;
  leavesAt: number;
  runningLeftMs: number | null;
}

export type FreeUpGroupId =
  | "custom-rules"
  | "backups"
  | "caches"
  | "member-documents";

export interface FreeUpGroup extends StoredSize {
  id: FreeUpGroupId;
}

export interface RulePreview extends StoredSize {
  waits: boolean;
  leavesAt: number | null;
  items: ItemWithPins[];
  stays: StayingShare[] | null;
  hidesSecrets: boolean;
}

export interface CustomRuleMatch {
  path: string;
  taskId: string | null;
  taskTitle: string | null;
  bytes: number;
  isInUse: boolean;
  leavesAt: number | null;
}

export interface CustomRulePreview extends StoredSize {
  pattern: string;
  scope: string;
  matches: CustomRuleMatch[];
  notIgnored: number;
}

export interface TaskWorktree {
  taskId: string;
  taskTitle: string;
  organisationId: string | null;
  isInUse: boolean;
  lastUsedAt: number;
}

export interface StoredPath {
  path: string;
  bytes: number;
}

export interface MatchedPaths {
  files: StoredPath[];
  notIgnored: number;
}

export interface PathSearch {
  pattern: string;
  lookedFor: string;
  matches: (path: string) => boolean;
}

export interface MatchingInput {
  taskId: string;
  searches: readonly PathSearch[];
  sizes: ReadonlyMap<string, number>;
  isHeldInside: boolean;
}

export interface RemoveMatchesInput {
  taskId: string;
  matches: (path: string) => boolean;
  isAsked: () => Promise<boolean>;
}

export interface TaskStorageSource {
  tasksOf(ids: readonly string[]): Promise<StoredTask[]>;
  inUse(taskIds: readonly string[]): Promise<ReadonlySet<string>>;
  worktrees(): Promise<TaskWorktree[]>;
  worktree(taskId: string): Promise<TaskWorktree | null>;
  matching(
    input: MatchingInput,
  ): Promise<ReadonlyMap<string, MatchedPaths> | null>;
  remove(input: RemoveMatchesInput): Promise<StoredSize>;
  documents(taskId: string): Promise<StoredPath[]>;
  clearFilesSetAside(): Promise<void>;
}

export interface StorageVersions {
  overview: number;
  items: number;
  choices: number;
  rules: number;
  removals: number;
  moves: number;
}
