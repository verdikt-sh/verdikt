import { createHash } from "node:crypto";
import { access, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";

import { CommandBus, QueryBus } from "@nestjs/cqrs";
import { BringBackItemsCommand } from "@repo/core/modules/device-storage/commands/bring-back-items/bring-back-items.command";
import { ChangeStorageChoicesCommand } from "@repo/core/modules/device-storage/commands/change-storage-choices/change-storage-choices.command";
import { RemoveStoredItemsCommand } from "@repo/core/modules/device-storage/commands/remove-stored-items/remove-stored-items.command";
import {
  DeviceStorageService,
  type MoveStatus,
  type StoredSize,
} from "@repo/core/modules/device-storage/device-storage.service";
import type {
  BroughtBackItems,
  RulePreview,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type { StorageChoicesChange } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { GetStorageChoicesQuery } from "@repo/core/modules/device-storage/queries/get-storage-choices/get-storage-choices.query";
import { ListMoveStatusesQuery } from "@repo/core/modules/device-storage/queries/list-move-statuses/list-move-statuses.query";
import { ListOnlyThereQuery } from "@repo/core/modules/device-storage/queries/list-only-there/list-only-there.query";
import { ListStoredItemsQuery } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.query";
import type { ListStoredItemsResponseDto } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.response.dto";
import { PreviewKeepRuleQuery } from "@repo/core/modules/device-storage/queries/preview-keep-rule/preview-keep-rule.query";
import type {
  PrunableKind,
  StoragePolicies,
} from "@repo/core/modules/server/domain/server/server-storage.types";
import {
  CONVERSATION_STORE_PORT,
  type ConversationStorePort,
} from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  STORAGE_MOVE_REPOSITORY,
  type StorageMoveRepositoryPort,
} from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import type { ServerRule } from "@repo/core/modules/storage-move/domain/services/server-deletion/server-deletion.domain-service";
import type { StorageMoveAggregate } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import { CoreStorageMoveModule } from "@repo/core/modules/storage-move/storage-move.module";
import { StorageMoveService } from "@repo/core/modules/storage-move/storage-move.service";
import { DisconnectCommand } from "@repo/core/modules/sync/commands/disconnect/disconnect.command";
import { MoveTaskToPersonalCommand } from "@repo/core/modules/sync/commands/move-task-to-personal/move-task-to-personal.command";
import { SyncReturnService } from "@repo/core/modules/sync/services/sync-return/sync-return.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { archiveTask } from "@repo/core/test-utils/archive-testing";
import {
  UPLOAD_TASK,
  writeUploadScript,
} from "@repo/core/test-utils/conversation-upload-testing";
import { runSync as syncOnce } from "@repo/core/test-utils/copy-deletion-testing";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";
import {
  bootSideFiles,
  type EarlierBed,
  SIDE_FEATURES,
  SIDE_SESSION,
  type SideFilesBed,
} from "@repo/core/test-utils/side-files-testing";
import { STORAGE_POLICIES_FEATURE } from "@repo/server-contract/protocol";
import { vi } from "vitest";

export const DAY_MS = 86_400_000;

const KEEPS_ALL: ServerRule = {
  keep: true,
  maxAgeDays: null,
  afterArchiveDays: null,
  whenFull: "stop",
  pending: null,
};

const MOVED_KINDS = [
  "conversations",
  "documents",
] as const satisfies readonly PrunableKind[];

async function isThere(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const FEATURES = [...SIDE_FEATURES, STORAGE_POLICIES_FEATURE];

const SYNC_WITHOUT_SCRIPT = CoreSyncModule.forRoot({ scriptFile: null });

export class StorageMoveBed {
  public rule: ServerRule = KEEPS_ALL;
  public receivedAt: Date | null = null;

  public constructor(
    public readonly side: SideFilesBed,
    private readonly directory: string,
  ) {}

  public get module(): SideFilesBed["uploads"]["module"] {
    return this.side.uploads.module;
  }

  public get moves(): StorageMoveService {
    return this.module.get(StorageMoveService);
  }

  public backInReach(): Promise<void> {
    return this.side.uploads.script({ features: FEATURES });
  }

  public hasFile(): Promise<boolean> {
    return isThere(this.side.file);
  }

  public get kept(): string {
    return join(this.directory, "conversations", SIDE_SESSION);
  }

  public hasCopy(): Promise<boolean> {
    return isThere(this.kept);
  }

  public choose(change: StorageChoicesChange): Promise<void> {
    return this.module
      .get(CommandBus, { strict: false })
      .execute(new ChangeStorageChoicesCommand({ change }));
  }

  public removeNow(): Promise<StoredSize> {
    return this.module.get(CommandBus, { strict: false }).execute(
      new RemoveStoredItemsCommand({
        items: [{ kind: "conversations", id: SIDE_SESSION }],
      }),
    );
  }

  public async moveAfter(days: 0 | 7 | 30 | null): Promise<void> {
    await this.choose({
      type: "choose",
      scope: CONNECTED_ORGANISATION_ID,
      keep: { conversations: days },
      send: {},
    });
    await this.moves.run();
  }

  public previewed(): Promise<RulePreview> {
    return this.module.get(QueryBus, { strict: false }).execute(
      new PreviewKeepRuleQuery({
        scope: CONNECTED_ORGANISATION_ID,
        keep: { conversations: 0 },
        inherit: [],
      }),
    );
  }

  public async archive(): Promise<void> {
    await this.turn("off");
    await archiveTask(this.module, {
      taskId: UPLOAD_TASK,
      at: this.side.uploads.clock.now(),
    });
  }

  public async turn(state: "on" | "off"): Promise<void> {
    const sessions = this.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
      { strict: false },
    );
    const session = await sessions.getById(SIDE_SESSION);
    if (session !== null) {
      session.turn(state, this.side.uploads.clock.now());
      await sessions.save(session);
    }
  }

  public async answerAgain(): Promise<void> {
    await this.side.uploads.script({ features: FEATURES });
    await this.side.uploads.server.check(CONNECTED_ORGANISATION_ID);
  }

  public async pass({ days }: { days: number }): Promise<void> {
    this.side.uploads.clock.advance(days * DAY_MS);
    await this.side.uploads.server.check(CONNECTED_ORGANISATION_ID);
    await this.moves.run();
  }

  public get repository(): StorageMoveRepositoryPort {
    return this.module.get<symbol, StorageMoveRepositoryPort>(
      STORAGE_MOVE_REPOSITORY,
      { strict: false },
    );
  }

  public get store(): ConversationStorePort {
    return this.module.get<symbol, ConversationStorePort>(
      CONVERSATION_STORE_PORT,
      { strict: false },
    );
  }

  public get leaving(): ConversationStorePort["leaving"] {
    return this.store.leaving;
  }

  public broughtBackFromScreen(): Promise<BroughtBackItems> {
    return this.module.get(CommandBus, { strict: false }).execute(
      new BringBackItemsCommand({
        items: [{ kind: "conversations", id: SIDE_SESSION }],
      }),
    );
  }

  public returnedElsewhere(): Promise<void> {
    return this.module
      .get(SyncReturnService, { strict: false })
      .followWithdrawal(UPLOAD_TASK, CONNECTED_ORGANISATION_ID);
  }

  public askedBack(): Promise<string> {
    return this.module
      .get(SessionService, { strict: false })
      .kept.bringBackWhole(SIDE_SESSION, { evenIfHere: false });
  }

  public goesOn(): Promise<void> {
    return this.module
      .get(SessionService, { strict: false })
      .bringConversationBack(SIDE_SESSION);
  }

  public async isInOrganisation(): Promise<boolean> {
    const owner = await this.module
      .get(TaskService, { strict: false })
      .sharedOwnerOf(UPLOAD_TASK);
    return owner?.orgId === CONNECTED_ORGANISATION_ID;
  }

  public prunesBeside(): void {
    vi.spyOn(
      this.side.uploads.api.conversationCopies,
      "listSides",
    ).mockResolvedValue({ ok: true, value: { files: [], nextCursor: null } });
  }

  public changeWhatIsRead(
    change: (raw: Buffer) => Buffer,
    when: (raw: Buffer) => boolean = () => true,
  ): () => void {
    const copies = this.side.uploads.api.conversationCopies;
    const read = copies.readChunk.bind(copies);
    const spy = vi
      .spyOn(copies, "readChunk")
      .mockImplementation(async (session, asked) => {
        const answer = await read(session, asked);
        if (!answer.ok) {
          return answer;
        }
        const raw = await promisify(gunzip)(answer.value.gzip);
        if (!when(raw)) {
          return answer;
        }
        const changed = change(raw);
        return {
          ok: true,
          value: {
            ...answer.value,
            gzip: new Uint8Array(await promisify(gzip)(changed)),
            hash: createHash("sha256").update(changed).digest("hex"),
          },
        };
      });
    return () => {
      spy.mockRestore();
    };
  }

  public row(): Promise<StorageMoveAggregate | null> {
    return this.repository.getByItem({
      kind: "conversations",
      itemId: SIDE_SESSION,
    });
  }

  public async restore(): Promise<void> {
    await this.module.get(TaskService, { strict: false }).restore(UPLOAD_TASK);
  }

  public async keepDocuments(files: Record<string, string>): Promise<void> {
    await this.disk.leaving.keepFiles({
      taskId: UPLOAD_TASK,
      files: Object.entries(files).map(([path, text]) => ({
        path,
        content: Buffer.from(text),
      })),
    });
    const storage = this.module.get(DeviceStorageService, { strict: false });
    await vi.waitFor(async () => {
      await syncOnce(this.module);
      const waiting = await storage.removalHeldAmong([
        { kind: "archived-documents", id: UPLOAD_TASK },
      ]);
      if (waiting.length > 0) {
        throw new Error("a document of the task still waits to be sent");
      }
    });
  }

  public keptDocuments(): Promise<string[] | null> {
    return this.disk.keptDocuments(UPLOAD_TASK);
  }

  public async moveDocumentsAfter(days: 0 | 7 | 30 | null): Promise<void> {
    await this.choose({
      type: "choose",
      scope: CONNECTED_ORGANISATION_ID,
      keep: { "archived-documents": days },
      send: { documents: true },
    });
    await this.moves.run();
  }

  public status(): Promise<MoveStatus | null> {
    return this.statusOf(SIDE_SESSION);
  }

  public documentStatus(): Promise<MoveStatus | null> {
    return this.statusOf(UPLOAD_TASK);
  }

  private get disk(): WorktreeDiskPort {
    return this.module.get<symbol, WorktreeDiskPort>(WORKTREE_DISK_PORT, {
      strict: false,
    });
  }

  private async statusOf(itemId: string): Promise<MoveStatus | null> {
    const listed = await this.module
      .get(QueryBus, { strict: false })
      .execute(new ListMoveStatusesQuery());
    return listed.find(({ id }) => id === itemId) ?? null;
  }

  public async onlyThere(
    orgId: string | null = CONNECTED_ORGANISATION_ID,
  ): Promise<string[]> {
    const listed = await this.module.get(QueryBus, { strict: false }).execute(
      new ListOnlyThereQuery({
        orgId,
        taskId: null,
      }),
    );
    return listed.map(({ id }) => id);
  }

  public async keepsShown(): Promise<{ isKnown: boolean; isUnread: boolean }> {
    const { scopes } = await this.module
      .get(QueryBus, { strict: false })
      .execute(new GetStorageChoicesQuery());
    const found = scopes.find(
      ({ scope }) => scope === CONNECTED_ORGANISATION_ID,
    );
    return {
      isKnown: (found?.serverKeeps ?? null) !== null,
      isUnread: found?.isServerKeepsUnread ?? false,
    };
  }

  public async placedOnServer(): Promise<string[]> {
    return (await this.itemsOnServer()).map(({ id }) => id);
  }

  public async comesBack(): Promise<string | null> {
    const item = (await this.itemsOnServer()).find(
      ({ id }) => id === SIDE_SESSION,
    );
    return item?.comesBack ?? null;
  }

  private async itemsOnServer(): Promise<ListStoredItemsResponseDto["items"]> {
    const { items } = await this.module
      .get(QueryBus, { strict: false })
      .execute(
        new ListStoredItemsQuery({
          kinds: ["conversations"],
          scope: "default",
          where: "server",
          search: "",
          searchKinds: [],
          sort: "size",
          groupBy: "none",
          cursor: null,
          limit: 10,
        }),
      );
    return items;
  }

  public leave(leavesBehind: boolean): Promise<void> {
    return this.module.get(CommandBus, { strict: false }).execute(
      new DisconnectCommand({
        orgId: CONNECTED_ORGANISATION_ID,
        leavesBehind,
      }),
    );
  }

  public returnTask(leavesBehind: boolean): Promise<void> {
    return this.module
      .get(CommandBus, { strict: false })
      .execute(
        new MoveTaskToPersonalCommand({ taskId: UPLOAD_TASK, leavesBehind }),
      );
  }

  public async bringBack(): Promise<string> {
    return (await this.moves.bringSessionBack(SIDE_SESSION)).brought;
  }

  public async loseAgentFile(): Promise<void> {
    await this.side.uploads.files.remove(this.side.file);
    await rm(join(this.directory, "projects"), { recursive: true });
  }

  public tell(): this {
    const { api, clock } = this.side.uploads;
    vi.spyOn(performance, "now").mockImplementation(() =>
      clock.now().getTime(),
    );
    const copies = api.conversationCopies;
    const list = copies.list.bind(copies);
    vi.spyOn(copies, "list").mockImplementation(async (session, asked) => {
      const answer = await list(session, asked);
      this.receivedAt ??= clock.now();
      const updatedAt = this.receivedAt.toISOString();
      return answer.ok
        ? {
            ok: true,
            value: {
              ...answer.value,
              copies: answer.value.copies.map((copy) => ({
                ...copy,
                updatedAt,
              })),
            },
          }
        : answer;
    });
    vi.spyOn(api.storage, "policies").mockImplementation(async (session) => {
      const answer = await api.storage.status(session);
      return answer.ok ? { ok: true, value: this.policies() } : answer;
    });
    return this;
  }

  private policies(): StoragePolicies {
    const { pending, ...rule } = this.rule;
    return {
      kinds: MOVED_KINDS.map((kind) => ({
        kind,
        ...rule,
        maxBytes: null,
        pending:
          pending === null
            ? null
            : {
                effectiveAt: pending.effectiveAt,
                replaces: { ...pending.replaces, maxBytes: null },
              },
      })),
      limit: { maxBytes: null, pending: null },
      heldUntil: null,
      now: this.side.uploads.clock.now().toISOString(),
    };
  }
}

export async function bootStorageMoves(
  directory: string,
  earlier: EarlierBed = {},
): Promise<StorageMoveBed> {
  await writeUploadScript(directory, { features: FEATURES });
  const side = await bootSideFiles(directory, {
    ...earlier,
    imports: [SYNC_WITHOUT_SCRIPT, CoreStorageMoveModule],
  });
  return new StorageMoveBed(side, directory).tell();
}
