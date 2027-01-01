import { Inject, Injectable } from "@nestjs/common";
import {
  type NamedInFolders,
  type PathsInFolder,
  STORED_FILES_PORT,
  type StoredFilesPort,
} from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";
import {
  DEVICE_KINDS,
  type DeviceKind,
  type StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  MovePlace,
  NotBackReason,
  NotBroughtBack,
  KnownServerKeeps,
  ServerKeepRule,
  StayingShare,
  AgentFolder,
  BrowsedItem,
  DeviceStoredKind,
  ItemRef,
  ItemWithPins,
  LatestEventsSource,
  ListedItem,
  ListedKind,
  MatchedPaths,
  MatchingInput,
  MayLeave,
  MeasuredSize,
  MoveSource,
  MoveStatus,
  OnlyThereAsk,
  OnlyThereSource,
  PathSearch,
  ServerKeepsSource,
  RoomLeft,
  RemoveMatchesInput,
  StorageVersions,
  RemovalHold,
  StoredItem,
  StoredPath,
  StoredSize,
  BroughtBackItems,
  StoredTask,
  TaskStorageSource,
  TaskWorktree,
  RemoveOne,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import {
  type MovableRef,
  type MoveRule,
  StorageChoicesDomainService,
} from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type {
  DeviceStorageChoices,
  KeepRules,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import {
  DocumentSendingService,
  type DocumentsSent,
  type SendsDocumentsInput,
} from "@repo/core/modules/device-storage/services/document-sending/document-sending.service";
import {
  type HeldAmount,
  HeldSendingService,
  type HeldSource,
} from "@repo/core/modules/device-storage/services/held-sending/held-sending.service";
import { KeptTablesService } from "@repo/core/modules/device-storage/services/kept-tables/kept-tables.service";
import {
  type EventsBound,
  LatestEventsService,
} from "@repo/core/modules/device-storage/services/latest-events/latest-events.service";
import { ListedKindsService } from "@repo/core/modules/device-storage/services/listed-kinds/listed-kinds.service";
import { LoadDaysService } from "@repo/core/modules/device-storage/services/load-days/load-days.service";
import { PendingRemovalsService } from "@repo/core/modules/device-storage/services/pending-removals/pending-removals.service";
import {
  type PastSent,
  SendingStateService,
} from "@repo/core/modules/device-storage/services/sending-state/sending-state.service";
import {
  type SendingAnswer,
  SendingService,
  type SendKind,
} from "@repo/core/modules/device-storage/services/sending/sending.service";
import {
  StorageChangesService,
  type WatchedStorage,
  type WatchStorageInput,
  type WatchStorageOptions,
} from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageLimitService } from "@repo/core/modules/device-storage/services/storage-limit/storage-limit.service";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { StoredTasksService } from "@repo/core/modules/device-storage/services/stored-tasks/stored-tasks.service";
import { TaskStorageSourceService } from "@repo/core/modules/device-storage/services/task-storage-source/task-storage-source.service";

export { scopeOf } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
export { listedItem } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

export type {
  AgentFolder,
  BrowsedItem,
  DeviceKind,
  DeviceStorageChoices,
  DeviceStoredKind,
  HeldAmount,
  HeldSource,
  ItemRef,
  ItemWithPins,
  KeepRules,
  ListedItem,
  ListedKind,
  MatchedPaths,
  MatchingInput,
  MayLeave,
  MeasuredSize,
  MovePlace,
  NotBackReason,
  NotBroughtBack,
  MoveSource,
  MoveStatus,
  OnlyThereAsk,
  PathSearch,
  RemovalHold,
  RemoveMatchesInput,
  RemoveOne,
  SendKind,
  KnownServerKeeps,
  ServerKeepRule,
  StayingShare,
  StorageScope,
  StoredItem,
  StoredPath,
  StoredSize,
  BroughtBackItems,
  StoredTask,
  TaskStorageSource,
  TaskWorktree,
};

@Injectable()
export class DeviceStorageService {
  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly stored: StorageChoicesService,
    private readonly sending: SendingService,
    private readonly states: SendingStateService,
    private readonly documents: DocumentSendingService,
    private readonly heldBack: HeldSendingService,
    private readonly moves: StorageMovesService,
    private readonly sizes: StorageOverviewService,
    private readonly shown: StorageChangesService,
    private readonly listed: ListedKindsService,
    private readonly held: StoredTasksService,
    private readonly chosen: StorageChoicesDomainService,
    private readonly tables: KeptTablesService,
    @Inject(STORED_FILES_PORT) private readonly files: StoredFilesPort,
    private readonly removals: PendingRemovalsService,
    private readonly load: LoadDaysService,
    private readonly latest: LatestEventsService,
    private readonly limit: StorageLimitService,
    private readonly tasks: TaskStorageSourceService,
  ) {}

  public register(kind: DeviceStoredKind): void {
    this.kinds.register(kind);
  }

  public missingKinds(): DeviceKind[] {
    const registered = new Set(this.kinds.all().map(({ name }) => name));
    return DEVICE_KINDS.filter((kind) => !registered.has(kind));
  }

  public registerListed(kind: ListedKind): void {
    this.listed.register(kind);
  }

  public registerHistory(kind: DeviceKind, name: string): void {
    this.listed.registerHistory(kind, name);
  }

  public holdRemovalWith(hold: RemovalHold): void {
    this.held.holdRemovalWith(hold);
  }

  public removalHeldAmong(items: readonly ItemRef[]): Promise<ItemRef[]> {
    return this.held.removalHeldAmong(items);
  }

  public keepsTables(kind: DeviceKind, tables: readonly string[]): void {
    this.tables.keeps(kind, tables);
  }

  public keptTables(): ReadonlyMap<string, DeviceKind> {
    return this.tables.declared();
  }

  public tableBytes(
    tables: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    return this.tables.bytesOf(tables);
  }

  public async kindTableBytes(kind: DeviceKind): Promise<number> {
    const sizes = await this.tables.bytesOf(this.tables.tablesOf(kind));
    return [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0);
  }

  public bytesOf(
    paths: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    return this.files.bytesOf(paths);
  }

  public bytesInside(
    input: PathsInFolder,
  ): Promise<ReadonlyMap<string, number>> {
    return this.files.bytesInside(input);
  }

  public writtenAtOf(
    paths: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    return this.files.writtenAtOf(paths);
  }

  public namesIn(folder: string): Promise<string[]> {
    return this.files.namesIn(folder);
  }

  public namedIn(input: NamedInFolders): Promise<string[]> {
    return this.files.namedIn(input);
  }

  public removeFiles(paths: readonly string[]): Promise<void> {
    return this.files.remove(paths);
  }

  public registerAgentFolder(folder: AgentFolder): void {
    this.kinds.registerAgentFolder(folder);
  }

  public moveWith(source: MoveSource): void {
    this.moves.moveWith(source);
  }

  public serverKeepsWith(source: ServerKeepsSource): void {
    this.moves.keepsWith(source);
  }

  public onlyThereWith(source: OnlyThereSource): void {
    this.moves.onlyThereWith(source);
  }

  public tasksWith(source: TaskStorageSource): void {
    this.tasks.register(source);
  }

  public choices(): Promise<DeviceStorageChoices | null> {
    return this.stored.read();
  }

  public moveRuleOf(
    choices: DeviceStorageChoices,
    of: { scope: StorageScope; item: MovableRef },
  ): MoveRule {
    return this.chosen.moveRuleOf(choices, of);
  }

  public keepIn(choices: DeviceStorageChoices, scope: StorageScope): KeepRules {
    return this.chosen.keepIn(choices, scope);
  }

  public sends(orgId: string | null, kind: SendKind): Promise<boolean> {
    return this.sending.sends(orgId, kind);
  }

  public areSendRulesFresh(orgId: string): boolean {
    return this.sending.areRulesFresh(orgId);
  }

  public sendAnswer(
    orgId: string | null,
    kind: SendKind,
  ): Promise<SendingAnswer> {
    return this.sending.answer(orgId, kind);
  }

  public roomLeft(kind: DeviceKind): Promise<RoomLeft | null> {
    return this.limit.roomLeft(kind);
  }

  public measured(): Promise<void> {
    return this.sizes.measured();
  }

  public keepsMore(): Promise<boolean> {
    return this.limit.keepsMore();
  }

  public eventsBound(): Promise<EventsBound> {
    return this.latest.bound();
  }

  public latestEventsWith(source: LatestEventsSource): void {
    this.latest.readWith(source);
  }

  public loadDays(): Promise<number | null> {
    return this.load.days();
  }

  public async takes(orgId: string | null, kind: SendKind): Promise<boolean> {
    await this.states.followMember(orgId);
    return this.sending.takes(orgId, kind);
  }

  public async sendsDocuments(
    input: SendsDocumentsInput,
  ): Promise<ReadonlySet<string>> {
    await this.states.followMember(input.orgId);
    return this.documents.sent(input);
  }

  public documentsSent(orgId: string | null): Promise<DocumentsSent> {
    return this.documents.which(orgId);
  }

  public sendingSince(orgId: string, kind: SendKind): Promise<Date | null> {
    return this.states.since(orgId, kind);
  }

  public pastOwed(orgId: string, kind: SendKind): Promise<number | null> {
    return this.states.pastOwed(orgId, kind);
  }

  public pastSent(sent: PastSent): Promise<void> {
    return this.states.pastSent(sent);
  }

  public holdWith(source: HeldSource): void {
    this.heldBack.holdWith(source);
  }

  public remeasure(kind: DeviceKind): void {
    this.sizes.remeasure(kind);
  }

  public changed(part: keyof StorageVersions): void {
    this.shown.changed(part);
  }

  public watch(
    input: WatchStorageInput,
    options: WatchStorageOptions,
  ): AsyncGenerator<WatchedStorage> {
    return this.shown.watch(input, options);
  }
}
